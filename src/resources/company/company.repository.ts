import { BaseAbstractRepository } from '../../common/repositories/base/base.abstract.repository';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Company } from './entities/company.entity';

export class CompanyRepository extends BaseAbstractRepository<Company> {
    constructor (
    @InjectRepository(Company)
    private readonly companyRepository: Repository<Company>,
    ) {
        super(companyRepository);
    }

    /** Ids of the rule and scheduler rows that currently belong to the company. */
    async findOneWithChildIds (id: number): Promise<{ ruleIds: number[]; schedulerIds: number[] }> {
        const company = await this.companyRepository.findOne({
            where: { id },
            relations: { companyDaysOffRules: true, daysOffSchedulers: true },
        });
        return {
            ruleIds: (company?.companyDaysOffRules ?? []).map((r) => r.id),
            schedulerIds: (company?.daysOffSchedulers ?? []).map((s) => s.id),
        };
    }

    setAgentAccess (id: number, enabled: boolean): Promise<void> {
        return this.companyRepository.update(id, { agentAccess: enabled }).then(() => undefined);
    }
}
