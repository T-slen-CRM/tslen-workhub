import { Role } from '@tslen-workhub/shared';
import { Caller } from '../../../../src/common/access/access.types';
import {
    effectiveCaller,
    isSuperadmin,
    sameTenant,
} from '../../../../src/common/access/tenant.util';

const caller = (role: Role, companyId: number | null): Caller => ({
    id: 5,
    role,
    companyId,
    email: 'user@example.com',
});

describe('tenant.util', () => {
    describe('sameTenant', () => {
        it('is true for equal non-null company ids', () => {
            expect(sameTenant(caller(Role.User, 1), { companyId: 1 })).toBe(true);
        });
        it('is false for different company ids', () => {
            expect(sameTenant(caller(Role.User, 1), { companyId: 2 })).toBe(false);
        });
        it('is false when both are null', () => {
            expect(sameTenant(caller(Role.User, null), { companyId: null })).toBe(false);
        });
        it('is false when only owner is null', () => {
            expect(sameTenant(caller(Role.User, 1), { companyId: null })).toBe(false);
        });
    });

    describe('isSuperadmin', () => {
        it('detects superadmin only', () => {
            expect(isSuperadmin(caller(Role.Superadmin, null))).toBe(true);
            expect(isSuperadmin(caller(Role.Admin, 1))).toBe(false);
        });
    });

    describe('effectiveCaller', () => {
        it('returns non-superadmin unchanged', () => {
            const c = caller(Role.Manager, 1);
            expect(effectiveCaller(c, { companyId: 9 })).toBe(c);
        });
        it('turns superadmin into admin of the owner company', () => {
            const c = caller(Role.Superadmin, null);
            expect(effectiveCaller(c, { companyId: 7 })).toEqual({
                ...c,
                role: Role.Admin,
                companyId: 7,
                viaSuperadmin: true,
            });
        });
        it('returns null for superadmin when owner has no company', () => {
            expect(effectiveCaller(caller(Role.Superadmin, null), { companyId: null })).toBeNull();
        });
    });
});
