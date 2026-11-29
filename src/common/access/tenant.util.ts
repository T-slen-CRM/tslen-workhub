import { Role } from '@tslen-workhub/shared';
import { Caller, Owner } from './access.types';

export function sameTenant (caller: Caller, owner: Owner): boolean {
    return (
        caller.companyId !== null &&
        owner.companyId !== null &&
        caller.companyId === owner.companyId
    );
}

export function isSuperadmin (caller: Caller): boolean {
    return caller.role === Role.Superadmin;
}

/**
 * Superadmin acts as the admin of the record's company; null when the
 * record has no company. Everyone else is returned unchanged.
 */
export function effectiveCaller (caller: Caller, owner: Owner): Caller | null {
    if (!isSuperadmin(caller)) {
        return caller;
    }
    if (owner.companyId === null) {
        return null;
    }
    return { ...caller, role: Role.Admin, companyId: owner.companyId, viaSuperadmin: true };
}
