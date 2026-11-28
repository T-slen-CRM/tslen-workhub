import { Role } from '@tslen-workhub/shared';
import { Users } from '../entities/users.entity';

export type PolicyUser = Pick<Users, 'id' | 'role' | 'companyId' | 'email'>;
export type UserUpdate = Partial<Record<string, unknown>>;
export type UserUpdatePolicyResult =
    | { allowed: true; update: Record<string, unknown> }
    | { allowed: false; reason: string };

/** Never writable through PATCH /users/:id, by anyone - silently dropped. */
const ALWAYS_STRIPPED = new Set(['id', 'tokenActivation', 'tokenReset', 'loginCount', 'lastLogin', 'createdAt']);

/**
 * The only fields a user without company-staff rights may change on their own
 * account. Everything else - isActive, chief/mentor, days off, groups,
 * probation, Google permissions and other cascaded relations - is staff-only.
 */
const SELF_EDITABLE = new Set([
    'firstName', 'lastName', 'country', 'avatar', 'address', 'phone',
    'skype', 'emailSpare', 'birthDay', 'language', 'email', 'password',
]);

const STAFF_ROLES = new Set<Role>([Role.Admin, Role.Manager]);

function deny (reason: string): UserUpdatePolicyResult {
    return { allowed: false, reason };
}

function isPresent (update: UserUpdate, field: string): boolean {
    return field in update && update[field] !== undefined;
}

function sameId (a: unknown, b: unknown): boolean {
    if (a == null || b == null) {
        return a == null && b == null;
    }
    return Number(a) === Number(b);
}

function sameEmail (a: unknown, b: unknown): boolean {
    return String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
}

/**
 * Decides whether `caller` may apply `update` to `target` via PATCH /users/:id,
 * and returns the sanitized update to actually apply.
 *
 * - Callers may edit themselves, or - as a company admin or manager - users in
 *   their own company.
 * - The Angular profile form sends the whole form on every save, so a
 *   privileged field is only rejected when it actually changes; fields a
 *   caller may not write are stripped rather than rejected.
 */
export function checkUserUpdatePolicy (
    caller: PolicyUser,
    target: PolicyUser,
    update: UserUpdate,
): UserUpdatePolicyResult {
    const isSelf = caller.id === target.id;
    // A caller with no company is never staff over anyone: without the
    // explicit null check, sameId(null, null) is true and two company-less
    // users would be treated as the same company, collapsing isolation.
    const isCompanyStaff = STAFF_ROLES.has(caller.role) && caller.companyId != null && sameId(caller.companyId, target.companyId);

    if (!isSelf && !isCompanyStaff) {
        return deny('not allowed to edit this user');
    }
    // A non-admin may not modify an admin - role demotion, deactivation, or any
    // other privileged change. Since staff now includes managers, without this
    // a company manager could demote or lock out the company's admin. Self-edits
    // are exempt (an admin editing their own profile).
    // A superadmin is provisioned out of band; company staff never touch one.
    if (!isSelf && target.role === Role.Superadmin) {
        return deny('only the user can modify a superadmin');
    }
    if (!isSelf && target.role === Role.Admin && caller.role !== Role.Admin) {
        return deny('only an admin can modify an admin');
    }
    if (isPresent(update, 'companyId') && !sameId(update['companyId'], target.companyId)) {
        return deny('companyId cannot be changed');
    }
    // superadmin is provisioned out of band (DB), never through the API.
    if (isPresent(update, 'role') && update['role'] === Role.Superadmin && target.role !== Role.Superadmin) {
        return deny('superadmin cannot be granted');
    }
    if (isPresent(update, 'role') && update['role'] !== target.role) {
        if (!isCompanyStaff || isSelf) {
            return deny('not allowed to change this role');
        }
        if (update['role'] === Role.Admin && caller.role !== Role.Admin) {
            return deny('only an admin can grant the admin role');
        }
    }
    if (isPresent(update, 'email') && !sameEmail(update['email'], target.email) && !isSelf) {
        return deny('only the user can change their own email');
    }
    const password = update['password'];
    if (typeof password === 'string' && password.length > 0 && !isSelf) {
        return deny('only the user can change their own password');
    }

    const sanitized: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(update)) {
        if (ALWAYS_STRIPPED.has(field)) {
            continue;
        }
        if (!isCompanyStaff && !SELF_EDITABLE.has(field)) {
            continue;
        }
        // Never persist an empty/non-string password: users.service only hashes
        // a truthy value, so an empty string would overwrite the stored hash
        // verbatim and lock the account out.
        if (field === 'password' && (typeof value !== 'string' || value.length === 0)) {
            continue;
        }
        // Email: skip a cosmetic no-op (case/whitespace only) so the raw padded
        // value never overwrites the stored one; persist a genuine change in its
        // canonical (trimmed, lower-cased) form so login look-ups stay stable.
        if (field === 'email') {
            if (sameEmail(value, target.email)) {
                continue;
            }
            sanitized[field] = String(value).trim().toLowerCase();
            continue;
        }
        sanitized[field] = value;
    }
    return { allowed: true, update: sanitized };
}
