import { Injectable } from '@nestjs/common';
import { Role } from '@tslen-workhub/shared';
import { ResourcePolicyFor } from '../../common/access/access.decorators';
import { AccessAction, Caller, Owner, ResourcePolicy } from '../../common/access/access.types';
import { UsersService } from './users.service';
import { isUserActive } from './utils/active-user-condition.util';

export interface UserOwner extends Owner {
    userId: number;
    role: Role;
    active: boolean;
}

const STAFF = new Set<Role>([Role.Admin, Role.Manager]);

/**
 * A user belongs to their Company. Anyone in it may read a colleague; which
 * fields a write may touch is decided per field by checkUserUpdatePolicy in
 * the controller. Creating users is Staff-only. Impersonation is a Company
 * admin acting as an active colleague who is not a Company admin; a
 * superadmin never impersonates.
 */
@Injectable()
@ResourcePolicyFor('user')
export class UsersPolicy implements ResourcePolicy<UserOwner> {
    constructor (private readonly usersService: UsersService) {}

    async resolve (id: number): Promise<UserOwner | null> {
        const row = await this.usersService.findPolicyUserById(id);
        if (!row) {
            return null;
        }
        return { companyId: row.companyId ?? null, userId: row.id, role: row.role, active: isUserActive({ isActive: row.isActive, lastDayInCompany: row.lastDayInCompany ?? null }) };
    }

    can (caller: Caller, owner: UserOwner, action: AccessAction): boolean {
        switch (action) {
        case 'read':
        case 'write':
            return true;
        case 'create':
            return STAFF.has(caller.role);
        case 'impersonate':
            return caller.role === Role.Admin
                && !caller.viaSuperadmin
                && caller.id !== owner.userId
                && owner.active
                && owner.role !== Role.Admin
                && owner.role !== Role.Superadmin;
        default:
            return false;
        }
    }
}
