import { Injectable } from '@nestjs/common';
import { Role } from '@tslen-workhub/shared';
import { ResourcePolicyFor } from '../../common/access/access.decorators';
import { AccessAction, Caller, Owner, ResourcePolicy } from '../../common/access/access.types';
import { CompanyRepository } from './company.repository';

/** A company owns itself: any member reads it, only its admin writes it. */
@Injectable()
@ResourcePolicyFor('company')
export class CompanyPolicy implements ResourcePolicy<Owner> {
    constructor (private readonly repository: CompanyRepository) {}

    async resolve (id: number): Promise<Owner | null> {
        const company = await this.repository.findOne(id);
        return company ? { companyId: company.id } : null;
    }

    can (caller: Caller, _owner: Owner, action: AccessAction): boolean {
        return action === 'read' || caller.role === Role.Admin;
    }
}
