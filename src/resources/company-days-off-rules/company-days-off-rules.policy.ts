import { Injectable } from '@nestjs/common';
import { Role } from '@tslen-workhub/shared';
import { ResourcePolicyFor } from '../../common/access/access.decorators';
import { AccessAction, Caller, Owner, ResourcePolicy } from '../../common/access/access.types';
import { CompanyDaysOffRulesRepository } from './company-days-off-rules.repository';

/** A rules row belongs to its company: any member reads it, only the company admin writes it. */
@Injectable()
@ResourcePolicyFor('companyDaysOffRules')
export class CompanyDaysOffRulesPolicy implements ResourcePolicy<Owner> {
    constructor (private readonly repository: CompanyDaysOffRulesRepository) {}

    async resolve (id: number): Promise<Owner | null> {
        const rule = await this.repository.findOne(id);
        return rule ? { companyId: rule.companyId } : null;
    }

    can (caller: Caller, _owner: Owner, action: AccessAction): boolean {
        return action === 'read' || caller.role === Role.Admin;
    }
}
