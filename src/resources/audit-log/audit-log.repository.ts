import { InjectRepository } from '@nestjs/typeorm';
import { DeepPartial, In, MoreThanOrEqual, Repository } from 'typeorm';
import { BaseAbstractRepository } from '../../common/repositories/base/base.abstract.repository';
import { AuditLog } from './entities/audit-log.entity';
import { Users } from '../users/entities/users.entity';
import { ApiToken } from '../api-tokens/entities/api-token.entity';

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
}
