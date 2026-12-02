import { InjectRepository } from '@nestjs/typeorm';
import { DeepPartial, In, MoreThanOrEqual, Repository } from 'typeorm';
import { BaseAbstractRepository } from '../../common/repositories/base/base.abstract.repository';
import { AuditLog } from './entities/audit-log.entity';
import { Users } from '../users/entities/users.entity';
import { ApiToken } from '../api-tokens/entities/api-token.entity';
import { Tasks } from '../tasks/entities/task.entity';
import { TaskComment } from '../tasks/entities/task-comment.entity';
import { ProjectPhasesRelation } from '../task-project/entities/project-phases-relation.entity';

/** What belongs to a Project now, to find its Activity in the audit log. */
export interface ProjectActivityScope {
    taskIds: number[];
    /** Comment id -> its task id, for the Project's tasks. */
    commentTaskIds: Map<number, number>;
    phaseIds: number[];
}

export class AuditLogRepository extends BaseAbstractRepository<AuditLog> {
    constructor (
        @InjectRepository(AuditLog)
        private readonly auditLogRepository: Repository<AuditLog>
    ) {
        super(auditLogRepository);
    }

    async insertMany (entries: DeepPartial<AuditLog>[]): Promise<void> {
        if (entries.length === 0) {
            return;
        }
        await this.auditLogRepository.insert(entries);
    }

    /**
     * Scoped through audit_logs.userId -> users.companyId. 'all' is the
     * superadmin view; a null company sees nothing (TypeORM drops a null
     * where-value, which would otherwise match every row).
     */
    async findRecent (
        maxAgeDays: number,
        limit: number,
        filters: { userIds?: number[]; resourceTypes?: string[] } = {},
        companyId: number | null | 'all'
    ): Promise<AuditLog[]> {
        if (companyId === null) {
            return [];
        }
        const since = new Date(Date.now() - maxAgeDays * 24 * 60 * 60 * 1000);
        const userIds = filters.userIds && filters.userIds.length > 0 ? filters.userIds : undefined;
        const resourceTypes = filters.resourceTypes && filters.resourceTypes.length > 0 ? filters.resourceTypes : undefined;

        if (companyId === 'all') {
            return this.auditLogRepository.find({
                where: {
                    createdAt: MoreThanOrEqual(since),
                    ...(userIds ? { userId: In(userIds) } : {}),
                    ...(resourceTypes ? { resourceType: In(resourceTypes) } : {}),
                },
                order: { createdAt: 'DESC' },
                take: limit,
            });
        }

        const query = this.auditLogRepository
            .createQueryBuilder('al')
            .innerJoin(Users, 'u', 'u.id = al.userId')
            .where('al.createdAt >= :since', { since })
            .andWhere('u.companyId = :companyId', { companyId });
        if (userIds) {
            query.andWhere('al.userId IN (:...userIds)', { userIds });
        }
        if (resourceTypes) {
            query.andWhere('al.resourceType IN (:...resourceTypes)', { resourceTypes });
        }
        return query.orderBy('al.createdAt', 'DESC').limit(limit).getMany();
    }

    // A row's top-level resourceType/resourceId only capture the first
    // non-secondary entity touched by its request (see audit-log.middleware.ts) -
    // a bulk action can bury changes to this entity deeper in the `changes`
    // JSONB array, so this has to query into it rather than the top-level
    // columns to find every row that touched the given entity.
    findEntityChanges (entityName: string, entityId: number, limit = 200): Promise<AuditLog[]> {
        return this.auditLogRepository
            .createQueryBuilder('al')
            .where(
                `EXISTS (
                    SELECT 1 FROM jsonb_array_elements(al.changes) AS change
                    WHERE change->>'entityName' = :entityName
                      AND change->>'entityId' = :entityId
                )`,
                { entityName, entityId: String(entityId) },
            )
            .orderBy('al."createdAt"', 'DESC')
            .limit(limit)
            .getMany();
    }

    // Revoked tokens included on purpose: history keeps naming the Agent.
    async findApiTokenNames (ids: number[]): Promise<Map<number, string>> {
        if (ids.length === 0) {
            return new Map();
        }
        const tokens = await this.auditLogRepository.manager.getRepository(ApiToken).find({
            where: { id: In(ids) },
            select: { id: true, name: true },
        });
        return new Map(tokens.map((token) => [token.id, token.name]));
    }

    /**
     * Ids of the Project's tasks deleted since the date. findProjectScope only
     * knows the tasks that still exist; without these, a deleted task's
     * earlier changes would drop out of the Project's Activity.
     */
    async findDeletedTaskIds (projectId: number, since: Date): Promise<number[]> {
        const rows: { id: string }[] = await this.auditLogRepository.query(
            `SELECT DISTINCT change->>'entityId' AS "id"
            FROM "audit_logs" al, jsonb_array_elements(al."changes") AS change
            WHERE al."createdAt" >= $1
              AND change->>'entityName' = 'Tasks'
              AND change->>'action' = 'delete'
              AND EXISTS (
                SELECT 1 FROM jsonb_array_elements(change->'fields') AS f
                WHERE f->>'field' = 'projectId' AND f->>'from' = $2
              )`,
            [since, String(projectId)],
        );
        return rows.map((row) => Number(row.id)).filter((id) => Number.isInteger(id));
    }

    async findProjectScope (projectId: number): Promise<ProjectActivityScope> {
        const manager = this.auditLogRepository.manager;
        const tasks = await manager.getRepository(Tasks).find({ where: { projectId }, select: { id: true } });
        const taskIds = tasks.map((task) => task.id);
        const comments = taskIds.length > 0
            ? await manager.getRepository(TaskComment).find({ where: { taskId: In(taskIds) }, select: { id: true, taskId: true } })
            : [];
        const relations = await manager.getRepository(ProjectPhasesRelation).find({ where: { projectId }, select: { phaseId: true } });
        return {
            taskIds,
            commentTaskIds: new Map(comments.map((comment) => [comment.id, comment.taskId])),
            phaseIds: relations.map((relation) => relation.phaseId).filter((id): id is number => id !== null && id !== undefined),
        };
    }

    // Rows with at least one change of the Project: one of its tasks (or a
    // task whose projectId field is this Project: deleted or moved out),
    // a comment on one of its tasks, one of its phases, or a phase being
    // linked to it. With taskOnly (the task filter), only that task and its
    // comments, so the row limit applies to what will be shown. The service
    // then keeps only the matching changes of each row. Ids are compared as
    // text, as stored in the JSONB.
    findProjectActivityRows (
        projectId: number,
        scope: ProjectActivityScope,
        since: Date,
        limit: number,
        options: { taskOnly: boolean } = { taskOnly: false },
    ): Promise<AuditLog[]> {
        const fieldIsProject = `EXISTS (
                SELECT 1 FROM jsonb_array_elements(change->'fields') AS f
                WHERE f->>'field' = 'projectId' AND (f->>'from' = :projectId OR f->>'to' = :projectId)
            )`;
        const branches = [
            options.taskOnly
                ? `(change->>'entityName' = 'Tasks' AND change->>'entityId' = ANY(:taskIds))`
                : `(change->>'entityName' = 'Tasks' AND (change->>'entityId' = ANY(:taskIds) OR ${fieldIsProject}))`,
            `(change->>'entityName' = 'TaskComment' AND (
                change->>'entityId' = ANY(:commentIds)
                OR EXISTS (
                    SELECT 1 FROM jsonb_array_elements(change->'fields') AS f
                    WHERE f->>'field' = 'taskId' AND (f->>'from' = ANY(:taskIds) OR f->>'to' = ANY(:taskIds))
                )
            ))`,
        ];
        if (!options.taskOnly) {
            branches.push(
                // A deleted phase is no longer linked, so it is matched by the Projects recorded with its deletion.
                `(change->>'entityName' = 'TaskPhase' AND (change->>'entityId' = ANY(:phaseIds) OR ${fieldIsProject}))`,
                `(change->>'entityName' = 'ProjectPhasesRelation' AND ${fieldIsProject})`,
            );
        }
        return this.auditLogRepository
            .createQueryBuilder('al')
            .where('al."createdAt" >= :since', { since })
            .andWhere(
                `EXISTS (
                    SELECT 1 FROM jsonb_array_elements(al.changes) AS change
                    WHERE ${branches.join('\n                    OR ')}
                )`,
                {
                    projectId: String(projectId),
                    taskIds: scope.taskIds.map(String),
                    commentIds: [...scope.commentTaskIds.keys()].map(String),
                    phaseIds: scope.phaseIds.map(String),
                },
            )
            .orderBy('al."createdAt"', 'DESC')
            .limit(limit)
            .getMany();
    }
}
