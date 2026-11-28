import { ProjectPermissionLevel, Role } from '@tslen-workhub/shared';
import { Caller, Owner } from '../../common/access/access.types';
import { sameTenant } from '../../common/access/tenant.util';

export const PROJECT_LEVEL_RANK: Record<ProjectPermissionLevel, number> = { read: 1, write: 2, admin: 3 };

export interface ProjectAccessInfo extends Owner {
    companyId: number | null;
    isMember: boolean;
    level: ProjectPermissionLevel | null;
}

/**
 * The caller's level on a project: a company admin has 'admin' on every
 * project of their own company; a member has their row's level (null
 * counts as 'write'); anyone else has none.
 */
export function effectiveProjectLevel (caller: Caller, info: ProjectAccessInfo): ProjectPermissionLevel | null {
    if (caller.role === Role.Admin && sameTenant(caller, info)) {
        return 'admin';
    }
    if (info.isMember) {
        return info.level ?? 'write';
    }
    return null;
}

export function meetsLevel (level: ProjectPermissionLevel | null, required: ProjectPermissionLevel): boolean {
    return level !== null && PROJECT_LEVEL_RANK[level] >= PROJECT_LEVEL_RANK[required];
}
