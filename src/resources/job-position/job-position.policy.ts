import { Injectable } from '@nestjs/common';
import { Role } from '@tslen-workhub/shared';
import { ResourcePolicyFor } from '../../common/access/access.decorators';
import { AccessAction, Caller, Owner, ResourcePolicy } from '../../common/access/access.types';
import { JobPositionRepository } from './job-position.repository';

/**
 * A job position belongs to its company. Anyone in the company may read;
 * only its admins and managers change them. A legacy position with no
 * company resolves to a null owner, which only a superadmin can reach.
 */
@Injectable()
@ResourcePolicyFor('jobPosition')
export class JobPositionPolicy implements ResourcePolicy<Owner> {
    constructor (private readonly repository: JobPositionRepository) {}

    async resolve (id: number): Promise<Owner | null> {
        const position = await this.repository.findOne(id);
        return position ? { companyId: position.companyId } : null;
    }

    can (caller: Caller, _owner: Owner, action: AccessAction): boolean {
        if (action === 'read') {
            return true;
        }
        return caller.role === Role.Admin || caller.role === Role.Manager;
    }
}
