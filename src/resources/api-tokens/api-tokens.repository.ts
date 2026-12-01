import { BaseAbstractRepository } from '../../common/repositories/base/base.abstract.repository';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ApiToken } from './entities/api-token.entity';
import { Company } from '../company/entities/company.entity';

export class ApiTokensRepository extends BaseAbstractRepository<ApiToken> {
    constructor (
        @InjectRepository(ApiToken)
        private readonly apiTokensRepository: Repository<ApiToken>
    ) {
        super(apiTokensRepository);
    }

    findAllForUser (userId: number): Promise<ApiToken[]> {
        return this.apiTokensRepository.find({
            where: { userId },
            order: { createdAt: 'DESC' },
        });
    }

    findByTokenHash (hash: string): Promise<ApiToken> {
        return this.apiTokensRepository.findOne({ where: { token: hash } });
    }

    async isAgentAccessOn (companyId: number): Promise<boolean> {
        const company = await this.apiTokensRepository.manager.getRepository(Company).findOne({
            where: { id: companyId },
            select: { id: true, agentAccess: true },
        });
        return company?.agentAccess === true;
    }

    markRevoked (id: number): Promise<void> {
        return this.apiTokensRepository.update(id, { revokedAt: new Date() }).then(() => undefined);
    }

    touchLastUsed (id: number): Promise<void> {
        return this.apiTokensRepository.update(id, { lastUsedAt: new Date() }).then(() => undefined);
    }
}
