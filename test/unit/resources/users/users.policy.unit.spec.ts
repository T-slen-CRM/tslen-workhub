import { Role } from '@tslen-workhub/shared';
import { Caller } from '../../../../src/common/access/access.types';
import { UserOwner, UsersPolicy } from '../../../../src/resources/users/users.policy';
import { UsersService } from '../../../../src/resources/users/users.service';

const caller = (role: Role, id = 1): Caller => ({ id, role, companyId: 1, email: 'c@example.com' });
const target = (over: Partial<UserOwner> = {}): UserOwner => ({ companyId: 1, userId: 2, role: Role.User, active: true, ...over });

describe('UsersPolicy', () => {
    const service = { findPolicyUserById: jest.fn() };
    const policy = new UsersPolicy(service as unknown as UsersService);

    describe('resolve', () => {
        it('unknown id: null', async () => {
            service.findPolicyUserById.mockResolvedValue(null);
            await expect(policy.resolve(9)).resolves.toBeNull();
        });
        it('maps the row, including whether the user is active', async () => {
            service.findPolicyUserById.mockResolvedValue({ id: 2, role: Role.Manager, companyId: 3, email: 'x@example.com', isActive: 1, lastDayInCompany: new Date(Date.now() - 86400000) });
            await expect(policy.resolve(2)).resolves.toEqual({ companyId: 3, userId: 2, role: Role.Manager, active: false });
        });
    });

    it.each([Role.User, Role.Manager, Role.Admin])('%s may read and reach write (fields checked by the update policy)', (role) => {
        expect(policy.can(caller(role), target(), 'read')).toBe(true);
        expect(policy.can(caller(role), target(), 'write')).toBe(true);
    });

    it('create: Staff only', () => {
        expect(policy.can(caller(Role.Admin), target(), 'create')).toBe(true);
        expect(policy.can(caller(Role.Manager), target(), 'create')).toBe(true);
        expect(policy.can(caller(Role.User), target(), 'create')).toBe(false);
    });

    it('delete: never through the API', () => {
        expect(policy.can(caller(Role.Admin), target(), 'delete')).toBe(false);
    });

    describe('impersonate', () => {
        it('Company admin → active non-admin colleague: allowed', () => {
            expect(policy.can(caller(Role.Admin), target(), 'impersonate')).toBe(true);
            expect(policy.can(caller(Role.Admin), target({ role: Role.Manager }), 'impersonate')).toBe(true);
        });
        it('Manager: denied', () => {
            expect(policy.can(caller(Role.Manager), target(), 'impersonate')).toBe(false);
        });
        it('target is a Company admin or superadmin: denied', () => {
            expect(policy.can(caller(Role.Admin), target({ role: Role.Admin }), 'impersonate')).toBe(false);
            expect(policy.can(caller(Role.Admin), target({ role: Role.Superadmin }), 'impersonate')).toBe(false);
        });
        it('inactive target: denied', () => {
            expect(policy.can(caller(Role.Admin), target({ active: false }), 'impersonate')).toBe(false);
        });
        it('self: denied', () => {
            expect(policy.can(caller(Role.Admin, 2), target(), 'impersonate')).toBe(false);
        });
        it('superadmin acting as the Company admin: denied', () => {
            expect(policy.can({ ...caller(Role.Admin, 99), viaSuperadmin: true }, target(), 'impersonate')).toBe(false);
        });
    });
});
