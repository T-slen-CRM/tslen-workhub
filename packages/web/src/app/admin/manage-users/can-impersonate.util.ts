import { Role } from '@tslen-workhub/shared';

interface RoleHolder {
  id: number;
  role: Role;
}

/**
 * Mirrors the backend Impersonation rule (UsersPolicy 'impersonate'): only a
 * Company admin, never onto oneself or another Company admin. Active-ness is
 * left to the backend, which answers 403 for an inactive target.
 */
export function canImpersonate(
  caller: Partial<RoleHolder> | undefined,
  targetId: number | undefined,
  users: readonly RoleHolder[] | undefined,
): boolean {
  if (caller?.role !== Role.Admin || targetId == null) {
    return false;
  }
  const target = users?.find((user) => user.id === targetId);
  return !!target && target.id !== caller.id && target.role !== Role.Admin && target.role !== Role.Superadmin;
}
