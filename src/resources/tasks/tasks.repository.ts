import { Tasks } from './entities/task.entity';
import { TaskAttachments } from './entities/task-attachments.entity';
import { BaseAbstractRepository } from '../../common/repositories/base/base.abstract.repository';
import { InjectRepository } from '@nestjs/typeorm';
import { DeepPartial, DeleteResult, EntityManager, FindOptionsWhere, In, IsNull, Repository } from 'typeorm';
import { CreateTaskDto } from './dto/create-task.dto';
import { TaskUserAssignmentRelation } from './entities/taskUserAssignment.entity';
import { Caller } from '../../common/access/access.types';
import { isSuperadmin } from '../../common/access/tenant.util';
import { Users } from '../users/entities/users.entity';
import { isUserActive } from '../users/utils/active-user-condition.util';
import { NotFoundException } from '@nestjs/common';
import { TaskProject } from '../task-project/entities/task-project.entity';
import { TaskKeyAlias } from './entities/task-key-alias.entity';
import { TaskPhase } from '../task-phase/entities/task-phase.entity';
import { pushAuditChange } from '../../common/audit-context.storage';

/** A stored/body projectId as a number, or null for a projectless task. */
function toProjectId (value: unknown): number | null {
    if (value === null || value === undefined || value === '') {
        return null;
    }
    const id = Number(value);
    return Number.isInteger(id) && id > 0 ? id : null;
}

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
    /** A project task gets the next number of its Project (see allocateNumber); a body's own number is ignored. */
    async createOneWithRelations (creteTaskDto: CreateTaskDto): Promise<Tasks> {
        return await this.entityManager.transaction(async transactionalEntityManager => {
            const projectId = toProjectId(creteTaskDto.projectId);
            const number = projectId !== null ? await this.allocateNumber(transactionalEntityManager, projectId) : null;
            const task =  await transactionalEntityManager.save(Tasks, { ...(creteTaskDto as unknown as DeepPartial<Tasks>), number });
            return transactionalEntityManager.findOne(Tasks,{ where: { id: task.id } });
        });
    }

    /**
     * Hands out the Project's next task number. The increment is a single
     * `UPDATE ... SET "lastTaskNumber" = "lastTaskNumber" + 1`, whose row
     * lock is held until the surrounding transaction ends, so concurrent
     * creates in one Project get distinct numbers; the counter only goes
     * up, so a number is never reused, even after a delete.
     */
    private async allocateNumber (manager: EntityManager, projectId: number): Promise<number> {
        await manager.increment(TaskProject, { id: projectId }, 'lastTaskNumber', 1);
        const project = await manager.findOne(TaskProject, {
            select: { id: true, lastTaskNumber: true },
            where: { id: projectId },
            loadEagerRelations: false,
        });
        if (!project) {
            throw new NotFoundException();
        }
        return Number(project.lastTaskNumber);
    }

    /**
     * The task whose current or old Task key is `<projectKey>-<number>` in
     * that Company; null when there is none. The Project is matched by its
     * key or, after the one-time correction, its previous key. Access
     * checks are the caller's job.
     */
    async findIdByKey (companyId: number, projectKey: string, number: number): Promise<number | null> {
        const project = await this.entityManager.findOne(TaskProject, {
            select: { id: true },
            where: { companyId, key: projectKey },
            loadEagerRelations: false,
        }) ?? await this.entityManager.findOne(TaskProject, {
            select: { id: true },
            where: { companyId, previousKey: projectKey },
            loadEagerRelations: false,
        });
        if (!project) {
            return null;
        }
        const task = await this.entityManager.findOne(Tasks, {
            select: { id: true },
            where: { projectId: project.id, number },
            loadEagerRelations: false,
        });
        if (task) {
            return Number(task.id);
        }
        const alias = await this.entityManager.findOne(TaskKeyAlias, {
            select: { id: true, taskId: true },
            where: { projectId: project.id, number },
            loadEagerRelations: false,
        });
        return alias ? Number(alias.taskId) : null;
    }
    /**
     * Writes each item's sanitized columns in one transaction (column
     * updates only, no cascade) and answers with the full reloaded tasks in
     * input order, since clients replace their copies with the broadcast.
     */
    async multiReordering (items: TaskReorderWrite[]): Promise<Tasks[]> {
        return await this.entityManager.transaction(async (manager) => {
            const ids = items.map((item) => item.id);
            if (ids.length === 0) {
                return [];
            }
            const storedPhaseIds = await this.findPhaseIds(manager, ids);
            for (const { id, ...columns } of items) {
                if (Object.keys(columns).length > 0) {
                    await manager.update(Tasks, { id }, columns);
                }
            }
            await this.recordPhaseMoves(manager, items, storedPhaseIds);
            const rows = await manager.find(Tasks, { where: { id: In(ids) } });
            const byId = new Map(rows.map((row) => [row.id, row]));
            return ids.map((id) => byId.get(id)).filter((row): row is Tasks => row !== undefined);
        });
    }

    private async findPhaseIds (manager: EntityManager, ids: number[]): Promise<Map<number, number | null>> {
        const rows = await manager.find(Tasks, {
            select: { id: true, phaseId: true },
            where: { id: In(ids) },
            loadEagerRelations: false,
        });
        return new Map(rows.map((row) => [Number(row.id), row.phaseId ?? null]));
    }

    /**
     * manager.update reaches the audit subscriber without the task's id (a
     * QueryBuilder write), so a card dragged to another phase is recorded
     * here, the way the subscriber records a saved task. Order-only changes
     * are left out.
     */
    private async recordPhaseMoves (
        manager: EntityManager,
        items: TaskReorderWrite[],
        storedPhaseIds: Map<number, number | null>,
    ): Promise<void> {
        const moves = items
            .filter((item) => item.phaseId !== undefined && storedPhaseIds.has(Number(item.id)))
            .map((item) => ({ id: Number(item.id), from: storedPhaseIds.get(Number(item.id)) ?? null, to: item.phaseId ?? null }))
            .filter((move) => move.from !== move.to);
        if (moves.length === 0) {
            return;
        }
        const phaseIds = [...new Set(moves.flatMap((move) => [move.from, move.to]).filter((id): id is number => id !== null))];
        const phases = await manager.find(TaskPhase, {
            select: { id: true, name: true },
            where: { id: In(phaseIds) },
            loadEagerRelations: false,
        });
        const names = new Map(phases.map((phase) => [Number(phase.id), phase.name ?? null]));
        for (const move of moves) {
            pushAuditChange({
                entityName: 'Tasks',
                entityId: move.id,
                action: 'update',
                fields: [{
                    field: 'phaseId',
                    from: move.from,
                    fromLabel: move.from !== null ? names.get(move.from) ?? null : null,
                    to: move.to,
                    toLabel: move.to !== null ? names.get(move.to) ?? null : null,
                }],
            });
        }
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
    /**
     * A task that changes Project takes the next number there (none when it
     * becomes projectless) and its old key is kept as an alias (ADR 0005);
     * otherwise the stored number stays, whatever the body says.
     */
    async updateOneWithRelations (updateTaskDto: CreateTaskDto): Promise<Tasks> {
        return await this.entityManager.transaction(async transactionalEntityManager => {
            const id = Number(updateTaskDto.id);
            const stored = await transactionalEntityManager.findOne(Tasks, {
                select: { id: true, projectId: true, number: true },
                where: { id },
                loadEagerRelations: false,
                // Held until the transaction ends: a concurrent move of the
                // same task waits and then sees the new Project and number,
                // instead of aliasing the same old key twice.
                lock: { mode: 'pessimistic_write' },
            });
            const storedProjectId = toProjectId(stored?.projectId);
            const storedNumber = stored?.number ?? null;
            const projectId = toProjectId(updateTaskDto.projectId);
            let number = storedNumber;
            if (stored && projectId !== storedProjectId) {
                if (storedProjectId !== null && storedNumber !== null) {
                    await transactionalEntityManager.save(TaskKeyAlias, { taskId: id, projectId: storedProjectId, number: storedNumber });
                }
                number = projectId !== null ? await this.allocateNumber(transactionalEntityManager, projectId) : null;
            }
            const task =  await transactionalEntityManager.save(Tasks, { ...(updateTaskDto as unknown as DeepPartial<Tasks>), number });
            return transactionalEntityManager.findOne(Tasks,{ where: { id: task.id } });
        });
    }
    /**
     * Used by BaseAbstractService.delete. repository.delete(id) reaches the
     * audit subscriber without the row, so the deletion is recorded here, with
     * the fields Project Activity and history need (title, Project, phase, number).
     */
    async deleteOneWithRelations (id: number, entity: Tasks): Promise<DeleteResult> {
        const result = await this.entityManager.delete(Tasks, id);
        pushAuditChange({
            entityName: 'Tasks',
            entityId: id,
            action: 'delete',
            fields: [
                { field: 'title', from: entity.title ?? null },
                { field: 'projectId', from: entity.projectId ?? null },
                { field: 'phaseId', from: entity.phaseId ?? null },
                { field: 'number', from: entity.number ?? null },
            ],
        });
        return result;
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
