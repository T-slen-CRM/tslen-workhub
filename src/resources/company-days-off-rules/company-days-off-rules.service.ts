import { Injectable } from '@nestjs/common';
import { BaseAbstractService } from '../../common/services/base/base.abstract.service';
import { CompanyDaysOffRules } from './entities/company-days-off-rules.entity';
import { BaseInterfaceService } from '../../common/services/base/base.interface.service';
import { CompanyDaysOffRulesRepository } from './company-days-off-rules.repository';
import { sanitizeCompanyDaysOffRuleUpdate } from './company-days-off-rules-write.sanitizer';

@Injectable()
export class CompanyDaysOffRulesService extends BaseAbstractService<CompanyDaysOffRules> implements BaseInterfaceService{
    constructor (
    private readonly repository: CompanyDaysOffRulesRepository,
    ) {
        super(repository, null);
        this.currentRepository = repository;
    }

    /** Only allowlisted scalar columns persist; companyId and the body id never change. */
    override update (id: number, data: unknown): Promise<CompanyDaysOffRules> {
        return super.update(id, sanitizeCompanyDaysOffRuleUpdate(data, id));
    }
}
