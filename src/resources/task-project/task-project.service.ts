import {
    BadRequestException,
    ConflictException,
    forwardRef,
    Inject,
    Injectable,
    Logger,
    NotFoundException,
    ForbiddenException,
} from '@nestjs/common';
import { isValidProjectKey, normalizeProjectKey, ProjectPermissionLevel, Role } from '@tslen-workhub/shared';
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

/** Postgres `unique_violation`. */
const UNIQUE_VIOLATION = '23505';
/** The unique indexes that keep a Project key (current or previous) unique within a Company. */
const PROJECT_KEY_INDEXES = ['taskProject_companyId_key_uq', 'taskProject_companyId_previousKey_uq'];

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
     * re-pointed. The Project key is required: 400 when it is not 2-6
     * Latin letters, 409 when the Company already uses it.
     */
    async create (data: CreateTaskProjectDto, caller: Caller): Promise<TaskProject> {
        const key = this.validKey(data?.key);
        const ctx = await this.repository.loadWriteContext(null, caller.companyId, referencedUserIds(data));
        const clean = sanitizeTaskProjectWrite(data, 'create', ctx);
        const permissions = clean.taskProjectPermissions ?? [];
        if (await this.repository.isKeyTaken(caller.companyId, key, null)) {
            throw new ConflictException('Project key is already used in this Company');
        }
        const own = permissions.find((permission) => permission.userId === caller.id);
        if (own) {
            own.permission = 'admin';
        } else {
            permissions.push({ userId: caller.id, permission: 'admin' });
        }
        const created = await this.mapKeyConflict(() => super.create({
            ...clean,
            companyId: caller.companyId,
            // A key chosen on create is fixed at once; only generated keys get a correction.
            key,
            keyChangeable: false,
            taskProjectPermissions: permissions,
        } as unknown as CreateTaskProjectDto, caller));
        await this.resyncRoom(created?.id);
        return this.reload(created);
    }

    /**
     * `level` is the caller's effective project level (from the access
     * check): only 'admin' may change anything but the phase order.
     * Only allowlisted fields are written; the stored companyId and id win,
     * and nested rows must belong to this project / its company (403
     * otherwise, nothing saved). `asCaller` is the caller as the access
     * check saw them (a superadmin as the project's Company admin); only a
     * Company admin may change the key (see keyChange).
     */
    async update (
        id: number,
        data: UpdateTaskProjectDto,
        level: ProjectPermissionLevel | null = null,
        asCaller: Caller | null = null,
    ): Promise<TaskProject> {
        // The policy already gates PATCH at 'write'; a missing level never writes.
        if (!meetsLevel(level, 'write')) {
            throw new ForbiddenException();
        }
        const project = await this.repository.findOne(id);
        if (!project) {
            throw new NotFoundException();
        }
        const keyChange = await this.keyChange(data?.key, project, asCaller);
        const ctx = {
            ...await this.repository.loadWriteContext(id, project.companyId, referencedUserIds(data)),
            callerLevel: level,
            storedProject: project as unknown as Record<string, unknown>,
        };
        const clean = sanitizeTaskProjectWrite(data, 'update', ctx);
        const saved = await this.mapKeyConflict(() => super.update(id, { ...clean, ...keyChange } as unknown as UpdateTaskProjectDto));
        if (clean.taskProjectPermissions !== undefined) {
            await this.resyncRoom(id);
        }
        return this.reload(saved);
    }

    /**
     * isKeyTaken runs before the write, so two concurrent writes of the
     * same key can both pass it; the unique index then rejects the second,
     * which is answered as the same 409 instead of a 500.
     */
    private async mapKeyConflict<T> (write: () => Promise<T>): Promise<T> {
        try {
            return await write();
        } catch (error) {
            const { code, constraint } = (error ?? {}) as { code?: string; constraint?: string };
            if (code === UNIQUE_VIOLATION && PROJECT_KEY_INDEXES.includes(constraint)) {
                throw new ConflictException('Project key is already used in this Company');
            }
            throw error;
        }
    }

    /** The normalized key, or 400 when it is not 2-6 Latin letters. */
    private validKey (raw: unknown): string {
        const key = normalizeProjectKey(raw);
        if (!isValidProjectKey(key)) {
            throw new BadRequestException('key must be 2-6 Latin letters');
        }
        return key;
    }

    /**
     * The key columns to write for an update body (ADR 0005). Resending the
     * stored key (the frontend sends the whole project) changes nothing.
     * A different key is allowed only once, for a generated key, and only
     * to a Company admin: 403 otherwise, 400 for an invalid key and 409
     * for one the Company already uses. After that the key is fixed, and
     * the generated key is kept as `previousKey`.
     */
    private async keyChange (
        raw: unknown,
        project: TaskProject,
        asCaller: Caller | null,
    ): Promise<{ key: string; keyChangeable: false; previousKey: string } | Record<string, never>> {
        if (raw === undefined || raw === null || normalizeProjectKey(raw) === project.key) {
            return {};
        }
        if (!project.keyChangeable || asCaller?.role !== Role.Admin) {
            throw new ForbiddenException('Project key is fixed');
        }
        const key = this.validKey(raw);
        if (await this.repository.isKeyTaken(project.companyId, key, project.id)) {
            throw new ConflictException('Project key is already used in this Company');
        }
        // The generated key stays this Project's alias (ADR 0005), so its Task keys keep resolving.
        return { key, keyChangeable: false, previousKey: project.key };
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

