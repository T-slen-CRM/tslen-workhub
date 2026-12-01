import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { TasksService } from '../tasks/tasks.service';
import { TasksRepository } from '../tasks/tasks.repository';
import { TaskPhaseRepository } from '../task-phase/task-phase.repository';
import { TaskProjectRepository } from '../task-project/task-project.repository';
import { UsersRepository } from '../users/users.repository';
import { Tasks } from '../tasks/entities/task.entity';
import { Users } from '../users/entities/users.entity';
import { CreateExternalTaskDto } from './dto/create-external-task.dto';
import { CallerService } from '../../common/access/caller.service';
import { AccessEvaluator } from '../../common/access/access-evaluator.service';
import { Caller } from '../../common/access/access.types';
import { isUserActive } from '../users/utils/active-user-condition.util';
import { formatTaskKey } from '@tslen-workhub/shared';

/** A task as the external API answers it: with its Task key (null for a projectless task). */
export type ExternalTask = Tasks & { key: string | null };

@Injectable()
export class ExternalTasksService {
    constructor (
        private readonly tasksService: TasksService,
        private readonly tasksRepository: TasksRepository,
        private readonly taskPhaseRepository: TaskPhaseRepository,
        private readonly taskProjectRepository: TaskProjectRepository,
        private readonly usersRepository: UsersRepository,
        private readonly callerService: CallerService,
        private readonly accessEvaluator: AccessEvaluator,
    ) {}

    private async loadCaller (user: Users): Promise<Caller> {
        const caller = await this.callerService.load(user.id);
        if (!caller) {
            throw new UnauthorizedException();
        }
        return caller;
    }

    /** Adds each task's Task key, built from its Project's key and its number. */
    private async withKeys (tasks: Tasks[]): Promise<ExternalTask[]> {
        const projectIds = tasks
            .map((task) => task?.projectId)
            .filter((id): id is number => id !== null && id !== undefined)
            .map(Number);
        const keys = projectIds.length > 0 ? await this.taskProjectRepository.findKeys(projectIds) : new Map<number, string>();
        return tasks.map((task) => Object.assign(task, {
            key: task.projectId ? formatTaskKey(keys.get(Number(task.projectId)), task.number) : null,
        }));
    }

    async list (filters: { projectId?: number; phaseId?: number; status?: string }, user: Users): Promise<ExternalTask[]> {
        const caller = await this.loadCaller(user);
        const projectIds = await this.taskProjectRepository.findAccessibleProjectIds(caller);
        if (projectIds.length === 0 || (filters.projectId !== undefined && !projectIds.includes(filters.projectId))) {
            return [];
        }
        return this.withKeys(await this.tasksRepository.findAllFiltered(filters, projectIds));
    }

    /**
     * One task by id or by a current or old Task key (`WEB-42`) of the
     * token owner's Company. Unknown, another Company's and hidden tasks are 404.
     */
    async findOne (ref: string, user: Users): Promise<ExternalTask> {
        const caller = await this.loadCaller(user);
        const id = await this.tasksService.resolveReadableTaskId(ref, caller);
        const task = await this.tasksRepository.findOne(id);
        if (!task) {
            throw new NotFoundException();
        }
        return (await this.withKeys([task]))[0];
    }

    async listProjects (user: Users): Promise<{ id: number; name: string; key: string; phases: { id: number; name: string }[] }[]> {
        const caller = await this.loadCaller(user);
        const projectIds = await this.taskProjectRepository.findAccessibleProjectIds(caller);
        if (projectIds.length === 0) {
            return [];
        }
        return this.taskProjectRepository.findAllWithPhases(projectIds);
    }

    /**
     * A phase can be linked to several projects. Pick the lowest-id project the
     * caller may create tasks in; 403 when some are visible but none writable,
     * 404 when none is visible (no existence leak).
     */
    private async pickWritableProject (caller: Caller, phaseId: number): Promise<number> {
        const linked = [...await this.taskPhaseRepository.findProjectIds(phaseId)].sort((a, b) => a - b);
        if (linked.length === 0) {
            throw new NotFoundException(`TaskPhase ${phaseId} has no associated project`);
        }
        let forbidden: unknown = null;
        for (const projectId of linked) {
            try {
                await this.accessEvaluator.authorize(caller, 'task', 'create', { projectId });
                return projectId;
            } catch (error) {
                if (error instanceof NotFoundException) {
                    continue;
                }
                forbidden ??= error;
            }
        }
        if (forbidden) {
            throw forbidden;
        }
        throw new NotFoundException(`TaskPhase ${phaseId} not found`);
    }

    async create (dto: CreateExternalTaskDto, user: Users): Promise<ExternalTask> {
        const caller = await this.loadCaller(user);
        const phase = await this.taskPhaseRepository.findOne(dto.phaseId);
        if (!phase) {
            throw new NotFoundException(`TaskPhase ${dto.phaseId} not found`);
        }
        const projectId = await this.pickWritableProject(caller, dto.phaseId);

        let assigneeUserId: number | undefined;
        if (dto.assigneeEmail) {
            const notFound = new NotFoundException(`User with email ${dto.assigneeEmail} not found`);
            const info = await this.taskProjectRepository.findAccessInfo(projectId, caller.id);
            if (!info || info.companyId === null || info.companyId === undefined) {
                throw notFound;
            }
            // findOneByCondition forwards its argument to TypeORM's findOne(),
            // which needs the full { where } shape.
            const assignee = await this.usersRepository.findOneByCondition({
                where: { email: dto.assigneeEmail, companyId: info.companyId },
            } as never);
            if (!assignee || !isUserActive(assignee)) {
                throw notFound;
            }
            assigneeUserId = assignee.id;
        }

        // TasksService.create sanitizes the body and forces the token owner as
        // author (createdBy/createdByName) and createdAt.
        const created = await this.tasksService.create({
            title: dto.title,
            description: dto.description ?? null,
            phaseId: dto.phaseId,
            projectId,
            priority: dto.priority ?? '',
            assignessEmail: dto.assigneeEmail ?? null,
            taskUserAssignmentRelations: assigneeUserId !== undefined ? [{ userId: assigneeUserId }] : undefined,
        } as never, caller);
        return (await this.withKeys([created]))[0];
    }
}
