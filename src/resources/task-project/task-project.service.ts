import { forwardRef, Inject, Injectable, Logger, NotFoundException, ForbiddenException } from '@nestjs/common';
import { ProjectPermissionLevel } from '@tslen-workhub/shared';
import { BaseAbstractService } from '../../common/services/base/base.abstract.service';
import { TaskProject } from './entities/task-project.entity';
import { TaskProjectRepository } from './task-project.repository';
import { referencedUserIds, sanitizeTaskProjectWrite } from './task-project-write.sanitizer';
import { ErrorService } from '../../common/services/error/error.service';
import { Caller } from '../../common/access/access.types';
import { CreateTaskProjectDto } from './dto/create-task-project.dto';
import { UpdateTaskProjectDto } from './dto/update-task-project.dto';
import { meetsLevel } from './project-access';
import { TasksGateway } from '../tasks/gateway/tasks.gateway';

@Injectable()
export class TaskProjectService extends BaseAbstractService<TaskProject, CreateTaskProjectDto, UpdateTaskProjectDto>{
    private readonly logger = new Logger(TaskProjectService.name);

    constructor (
    protected readonly repository: TaskProjectRepository,
    protected readonly errorService: ErrorService,
    // TasksModule imports this module (TaskPolicy needs the repository), so
    // the gateway comes back through a forward reference.
    @Inject(forwardRef(() => TasksGateway))
    private readonly tasksGateway: TasksGateway,
    ) {
        super(repository, errorService);
        this.currentRepository = repository;
    }

    /**
     * New project always belongs to the caller's company and has the caller
     * as a project admin. The body is reduced to the allowlist first
     * (see sanitizeTaskProjectWrite), so ids and nested rows can't be
     * re-pointed.
     */
    async create (data: CreateTaskProjectDto, caller: Caller): Promise<TaskProject> {
        const ctx = await this.repository.loadWriteContext(null, caller.companyId, referencedUserIds(data));
        const clean = sanitizeTaskProjectWrite(data, 'create', ctx);
        const permissions = clean.taskProjectPermissions ?? [];
        const own = permissions.find((permission) => permission.userId === caller.id);
        if (own) {
            own.permission = 'admin';
        } else {
            permissions.push({ userId: caller.id, permission: 'admin' });
        }
        const created = await super.create({
            ...clean,
            companyId: caller.companyId,
            taskProjectPermissions: permissions,
        } as unknown as CreateTaskProjectDto, caller);
        await this.resyncRoom(created?.id);
        return this.reload(created);
    }

    /**
     * `level` is the caller's effective project level (from the access
     * check): only 'admin' may change anything but the phase order.
     * Only allowlisted fields are written; the stored companyId and id win,
     * and nested rows must belong to this project / its company (403
     * otherwise, nothing saved).
     */
    async update (id: number, data: UpdateTaskProjectDto, level: ProjectPermissionLevel | null = null): Promise<TaskProject> {
        // The policy already gates PATCH at 'write'; a missing level never writes.
        if (!meetsLevel(level, 'write')) {
            throw new ForbiddenException();
        }
        const project = await this.repository.findOne(id);
        if (!project) {
            throw new NotFoundException();
        }
        const ctx = {
            ...await this.repository.loadWriteContext(id, project.companyId, referencedUserIds(data)),
            callerLevel: level,
            storedProject: project as unknown as Record<string, unknown>,
        };
        const clean = sanitizeTaskProjectWrite(data, 'update', ctx);
        const saved = await super.update(id, clean as unknown as UpdateTaskProjectDto);
        if (clean.taskProjectPermissions !== undefined) {
            await this.resyncRoom(id);
        }
        return this.reload(saved);
    }

    /**
     * Brings the tasks socket's `project:<id>` room in line with the
     * project's members. The write is already saved, so a failure here is
     * logged, not surfaced; members also get the right rooms on reconnect.
     */
    private async resyncRoom (projectId: number | undefined): Promise<void> {
        if (!projectId) {
            return;
        }
        try {
            await this.tasksGateway.resyncProjectRoom(projectId);
        } catch (error) {
            this.logger.warn(`resyncProjectRoom(${projectId}) failed: ${(error as Error)?.message}`);
        }
    }

    /**
     * Answer writes with the same shape as GET /:id: the saved payload is
     * the sanitized body, which no longer carries nested `phase`/`user`
     * objects the frontend reads from the response.
     */
    private async reload (saved: TaskProject | undefined): Promise<TaskProject> {
        if (!saved?.id) {
            return saved;
        }
        return (await this.repository.getOneWithRelations(saved.id)) ?? saved;
    }

    async findAll (caller: Caller): Promise<TaskProject[]> {
        return this.repository.getForCaller(caller);
    }
}

