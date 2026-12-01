import { Injectable } from '@nestjs/common';
import { BaseAbstractService } from '../../common/services/base/base.abstract.service';
import { Company } from './entities/company.entity';
import { CompanyRepository } from './company.repository';
import { sanitizeCompanyUpdate } from './company-write.sanitizer';
import { ErrorService } from '../../common/services/error/error.service';

@Injectable()
export class CompanyService extends BaseAbstractService<Company> {
    constructor (
    private readonly repository: CompanyRepository,
    errorService: ErrorService,
    ) {
        super(repository, errorService);
        this.currentRepository = repository;
    }

    /** Only allowlisted scalar columns persist, and child rows must already belong to this company. */
    override async update (id: number, data: unknown): Promise<Company> {
        const owned = await this.repository.findOneWithChildIds(id);
        const clean = sanitizeCompanyUpdate(data, id, {
            ruleIds: new Set(owned.ruleIds),
            schedulerIds: new Set(owned.schedulerIds),
        });
        return super.update(id, clean);
    }

    async setAgentAccess (id: number, enabled: boolean): Promise<{ agentAccess: boolean }> {
        await this.repository.setAgentAccess(id, enabled);
        return { agentAccess: enabled };
    }
}
