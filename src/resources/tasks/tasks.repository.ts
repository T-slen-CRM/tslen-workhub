import { Tasks } from './entities/task.entity';
import { TaskAttachments } from './entities/task-attachments.entity';
import { BaseAbstractRepository } from '../../common/repositories/base/base.abstract.repository';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, FindOptionsWhere, In, IsNull, Repository } from 'typeorm';
import { CreateTaskDto } from './dto/create-task.dto';
import { TaskUserAssignmentRelation } from './entities/taskUserAssignment.entity';
import { Caller } from '../../common/access/access.types';
import { isSuperadmin } from '../../common/access/tenant.util';
import { Users } from '../users/entities/users.entity';
import { isUserActive } from '../users/utils/active-user-condition.util';

export interface TaskWriteFacts {
    /** Referenced user ids that are active users → their companyId. */
    activeUserCompanyIds: Map<number, number | null>;
    /** Referenced attachment ids that are unattached and uploaded by the caller. */
    claimableAttachmentIds: Set<number>;
}

/** Fields a reorder may write; see TasksService.multiReordering. */
export interface TaskReorderWrite {
    id: number;
    orderId?: number | null;
    phaseId?: number | null;
}

export interface TaskAccessRow {
    projectId: number | null;
    createdBy: string | null;
    assigneeIds: number[];
}

export interface TaskAttachmentAccessRow {
    taskId: number | null;
    uploadedBy: number | null;
}

export class TasksRepository extends BaseAbstractRepository<Tasks> {
    constructor (
    @InjectRepository(Tasks)
    private readonly tasksRepository: Repository<Tasks>,
    private readonly entityManager: EntityManager
    ) {
        super(tasksRepository);
    }
    async createOneWithRelations (creteTaskDto: CreateTaskDto): Promise<Tasks> {
        return await this.entityManager.transaction(async transactionalEntityManager => {
            const task =  await transactionalEntityManager.save(Tasks, creteTaskDto);
            return transactionalEntityManager.findOne(Tasks,{ where: { id: task.id } });
        });
    }
    /**
     * Writes each item's sanitized columns in one transaction (column
     * updates only, no cascade) and answers with the full reloaded tasks in
     * input order, since clients replace their copies with the broadcast.
     */
    async multiReordering (items: TaskReorderWrite[]): Promise<Tasks[]> {
        return await this.entityManager.transaction(async (manager) => {
            for (const { id, ...columns } of items) {
                if (Object.keys(columns).length > 0) {
                    await manager.update(Tasks, { id }, columns);
                }
            }
            const ids = items.map((item) => item.id);
            if (ids.length === 0) {
                return [];
            }
            const rows = await manager.find(Tasks, { where: { id: In(ids) } });
            const byId = new Map(rows.map((row) => [row.id, row]));
            return ids.map((id) => byId.get(id)).filter((row): row is Tasks => row !== undefined);
        });
    }

    /** DB facts for sanitizeTaskWrite about the users and attachments a task body references. */
    async loadWriteFacts (callerId: number, userIds: number[], attachmentIds: number[]): Promise<TaskWriteFacts> {
        const users = userIds.length > 0
            ? await this.entityManager.find(Users, {
                select: { id: true, companyId: true, isActive: true, lastDayInCompany: true },
                where: { id: In(userIds) },
                loadEagerRelations: false,
            })
            : [];
        const attachments = attachmentIds.length > 0
            ? await this.entityManager.find(TaskAttachments, {
                select: { id: true },
                where: { id: In(attachmentIds), taskId: IsNull(), uploadedBy: callerId },
                loadEagerRelations: false,
            })
            : [];
        return {
            activeUserCompanyIds: new Map(users
                .filter((user) => isUserActive(user))
                .map((user) => [Number(user.id), user.companyId ?? null])),
            claimableAttachmentIds: new Set(attachments.map((row) => Number(row.id))),
        };
    }
    async updateOneWithRelations (updateTaskDto: CreateTaskDto): Promise<Tasks> {
        return await this.entityManager.transaction(async transactionalEntityManager => {
            const task =  await transactionalEntityManager.save(Tasks, updateTaskDto);
            return transactionalEntityManager.findOne(Tasks,{ where: { id: task.id } });
        });
    }
    async deleteAttachment (id: number): Promise<void> {
        await this.entityManager.delete(TaskAttachments, id);
    }
    async saveAttachments (attachments: TaskAttachments[]): Promise<TaskAttachments[]> {
        return await this.entityManager.save(TaskAttachments, attachments);
    }
    /** Filtered tasks, never outside `projectIds` (an explicit projectId filter is intersected with it). */
    findAllFiltered (
        filters: { projectId?: number; phaseId?: number; status?: string },
        projectIds: number[],
    ): Promise<Tasks[]> {
        if (filters.projectId !== undefined && !projectIds.includes(filters.projectId)) {
            return Promise.resolve([]);
        }
        const where: FindOptionsWhere<Tasks> = {
            projectId: filters.projectId !== undefined ? filters.projectId : In(projectIds),
        };
        if (filters.phaseId !== undefined) {
            where.phaseId = filters.phaseId;
        }
        if (filters.status !== undefined) {
            where.status = filters.status as Tasks['status'];
        }
        return this.tasksRepository.find({ where });
    }

    /**
     * Tasks of the given projects plus the caller's projectless tasks
     * (created by or assigned to them). Assignment is looked up first and
     * matched by task id, so the eager assignee relation of the returned
     * tasks is never narrowed to the caller's own row. A superadmin reads
     * everything: every project's and every projectless task.
     */
    async findAllForCaller (caller: Caller, projectIds: number[]): Promise<Tasks[]> {
        if (isSuperadmin(caller)) {
            return this.entityManager.find(Tasks, { where: {} });
        }
        const assignments = await this.entityManager.find(TaskUserAssignmentRelation, {
            where: { userId: caller.id },
            select: { id: true, taskId: true },
            loadEagerRelations: false,
        });
        const assignedTaskIds = [...new Set(
            assignments.map((row) => row.taskId).filter((id): id is number => id !== null && id !== undefined),
        )];

        const where: FindOptionsWhere<Tasks>[] = [{ projectId: IsNull(), createdBy: String(caller.id) }];
        if (projectIds.length > 0) {
            where.unshift({ projectId: In(projectIds) });
        }
        if (assignedTaskIds.length > 0) {
            where.push({ projectId: IsNull(), id: In(assignedTaskIds) });
        }
        return this.entityManager.find(Tasks, { where });
    }

    /** What the task policy needs to resolve an owner; null for an unknown task. */
    async findAccessRow (id: number): Promise<TaskAccessRow | null> {
        const task = await this.entityManager.findOne(Tasks, {
            where: { id },
            select: { id: true, projectId: true, createdBy: true },
            loadEagerRelations: false,
        });
        if (!task) {
            return null;
        }
        const assignments = await this.entityManager.find(TaskUserAssignmentRelation, {
            where: { taskId: id },
            select: { id: true, userId: true },
            loadEagerRelations: false,
        });
        return {
            projectId: task.projectId ?? null,
            createdBy: task.createdBy ?? null,
            assigneeIds: assignments
                .map((row) => row.userId)
                .filter((userId): userId is number => userId !== null && userId !== undefined),
        };
    }

    /** What the attachment policy needs to resolve an owner; null for an unknown attachment. */
    async findAttachmentAccessRow (id: number): Promise<TaskAttachmentAccessRow | null> {
        const attachment = await this.entityManager.findOne(TaskAttachments, {
            where: { id },
            select: { id: true, taskId: true, uploadedBy: true },
            loadEagerRelations: false,
        });
        if (!attachment) {
            return null;
        }
        return { taskId: attachment.taskId ?? null, uploadedBy: attachment.uploadedBy ?? null };
    }
}
