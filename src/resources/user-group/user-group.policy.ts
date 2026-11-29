import { Injectable } from '@nestjs/common';
import { Role } from '@tslen-workhub/shared';
import { ResourcePolicyFor } from '../../common/access/access.decorators';
import { AccessAction, Caller, Owner, ResourcePolicy } from '../../common/access/access.types';
import { UserGroupRepository } from './user-group.repository';

const STAFF = new Set<Role>([Role.Admin, Role.Manager]);

/** A user group belongs to its Company; anyone in it reads, Staff manage. */
@Injectable()
@ResourcePolicyFor('userGroup')
export class UserGroupPolicy implements ResourcePolicy<Owner> {
    constructor (private readonly repository: UserGroupRepository) {}

    async resolve (id: number): Promise<Owner | null> {
        const group = await this.repository.findOne(id);
        return group ? { companyId: group.companyId } : null;
    }

    can (caller: Caller, _owner: Owner, action: AccessAction): boolean {
        if (action === 'read') {
            return true;
        }
        return (action === 'create' || action === 'write' || action === 'delete') && STAFF.has(caller.role);
    }
}
