import { Role } from '@tslen-workhub/shared';
import { checkUserUpdatePolicy, PolicyUser, UserUpdatePolicyResult } from '../../../../src/resources/users/utils/user-update-policy.util';

describe('checkUserUpdatePolicy', () => {
    const plainUser: PolicyUser = { id: 1, role: Role.User, companyId: 10, email: 'user@x.com' };
    const colleague: PolicyUser = { id: 2, role: Role.User, companyId: 10, email: 'colleague@x.com' };
    const admin: PolicyUser = { id: 3, role: Role.Admin, companyId: 10, email: 'admin@x.com' };
    const foreignAdmin: PolicyUser = { id: 4, role: Role.Admin, companyId: 20, email: 'foreign@y.com' };
    const manager: PolicyUser = { id: 5, role: Role.Manager, companyId: 10, email: 'manager@x.com' };
    const foreignManager: PolicyUser = { id: 6, role: Role.Manager, companyId: 20, email: 'fm@y.com' };

    function expectDenied (result: UserUpdatePolicyResult): void {
        expect(result.allowed).toBe(false);
        const reason = 'reason' in result ? result.reason : '';
        expect(reason.length).toBeGreaterThan(0);
    }

    function allowedUpdate (result: UserUpdatePolicyResult): Record<string, unknown> {
        expect(result.allowed).toBe(true);
        return 'update' in result ? result.update : {};
    }

    it('denies a plain user editing another user in the same company', () => {
        expectDenied(checkUserUpdatePolicy(plainUser, colleague, { firstName: 'x' }));
    });

    it('denies an admin editing a user in another company', () => {
        expectDenied(checkUserUpdatePolicy(foreignAdmin, colleague, { firstName: 'x' }));
    });

    it('denies a manager editing a user in another company', () => {
        expectDenied(checkUserUpdatePolicy(foreignManager, colleague, { firstName: 'x' }));
    });

    it('allows a same-company manager to edit a colleague', () => {
        expect(allowedUpdate(checkUserUpdatePolicy(manager, colleague, { firstName: 'x', isActive: 0 })))
            .toEqual({ firstName: 'x', isActive: 0 });
    });

    it('allows self-save of the full profile form unchanged', () => {
        const update = { firstName: 'New', role: plainUser.role, companyId: plainUser.companyId, isActive: 1, chiefId: null };
        expect(checkUserUpdatePolicy(plainUser, plainUser, update).allowed).toBe(true);
    });

    it('strips non-profile fields and nested relations from a plain self-edit', () => {
        const update = {
            firstName: 'New',
            phone: '123',
            isActive: 1,
            chiefId: 99,
            lastDayInCompany: null,
            daysOff: { id: 1, vacationDays: 999 },
            userChiefRelations: [{ id: 7, userId: 2, chiefId: 1 }],
            userRelationToGroups: [],
            googlePermissions: {},
            userProbation: { isProbation: 0 },
        };
        expect(allowedUpdate(checkUserUpdatePolicy(plainUser, plainUser, update))).toEqual({ firstName: 'New', phone: '123' });
    });

    it('always strips a body id so the URL id is the only target', () => {
        expect(allowedUpdate(checkUserUpdatePolicy(plainUser, plainUser, { id: 99, firstName: 'x' }))).toEqual({ firstName: 'x' });
        expect(allowedUpdate(checkUserUpdatePolicy(admin, colleague, { id: 99, firstName: 'x' }))).toEqual({ firstName: 'x' });
    });

    it('always strips token and login-counter fields', () => {
        const update = { firstName: 'x', tokenReset: 't', tokenActivation: 't', loginCount: 5, lastLogin: new Date() };
        expect(allowedUpdate(checkUserUpdatePolicy(admin, colleague, update))).toEqual({ firstName: 'x' });
    });

    it('denies a user changing their own role', () => {
        expectDenied(checkUserUpdatePolicy(plainUser, plainUser, { role: Role.Admin }));
    });

    it('denies anyone changing companyId', () => {
        expectDenied(checkUserUpdatePolicy(plainUser, plainUser, { companyId: 20 }));
        expectDenied(checkUserUpdatePolicy(admin, colleague, { companyId: 20 }));
    });

    it('treats a numeric-string companyId equal to the current one as unchanged', () => {
        expect(checkUserUpdatePolicy(plainUser, plainUser, { companyId: '10', firstName: 'x' }).allowed).toBe(true);
    });

    it("allows a same-company admin to change another user's role", () => {
        expect(checkUserUpdatePolicy(admin, colleague, { role: Role.Manager }).allowed).toBe(true);
    });

    it("allows a same-company manager to change another user's role, but not to admin", () => {
        expect(checkUserUpdatePolicy(manager, colleague, { role: Role.Manager }).allowed).toBe(true);
        expectDenied(checkUserUpdatePolicy(manager, colleague, { role: Role.Admin }));
    });

    it('denies a manager changing their own role', () => {
        expectDenied(checkUserUpdatePolicy(manager, manager, { role: Role.Admin }));
    });

    it('denies a manager demoting an admin', () => {
        expectDenied(checkUserUpdatePolicy(manager, admin, { role: Role.User }));
        expectDenied(checkUserUpdatePolicy(manager, admin, { role: Role.Manager }));
    });

    it('denies a manager deactivating or otherwise editing an admin', () => {
        expectDenied(checkUserUpdatePolicy(manager, admin, { isActive: 0 }));
        expectDenied(checkUserUpdatePolicy(manager, admin, { firstName: 'x' }));
    });

    it('allows an admin to change another admin in the same company', () => {
        const other: PolicyUser = { id: 7, role: Role.Admin, companyId: 10, email: 'admin2@x.com' };
        expect(checkUserUpdatePolicy(admin, other, { role: Role.Manager }).allowed).toBe(true);
    });

    it('allows an admin to edit their own profile', () => {
        expect(checkUserUpdatePolicy(admin, admin, { firstName: 'x' }).allowed).toBe(true);
    });

    it('denies a company-less manager editing another company-less user (no null-company collapse)', () => {
        const noCoMgr: PolicyUser = { id: 8, role: Role.Manager, companyId: null, email: 'm@x.com' };
        const noCoUser: PolicyUser = { id: 9, role: Role.User, companyId: null, email: 'u@x.com' };
        expectDenied(checkUserUpdatePolicy(noCoMgr, noCoUser, { firstName: 'x' }));
    });

    it('still lets a company-less user edit their own profile', () => {
        const noCo: PolicyUser = { id: 8, role: Role.User, companyId: null, email: 'u@x.com' };
        expect(checkUserUpdatePolicy(noCo, noCo, { firstName: 'x' }).allowed).toBe(true);
    });

    it("denies an admin changing another user's password", () => {
        expectDenied(checkUserUpdatePolicy(admin, colleague, { password: 'new-password-123' }));
    });

    it("denies an admin changing another user's email", () => {
        expectDenied(checkUserUpdatePolicy(admin, colleague, { email: 'taken@x.com' }));
    });

    it('treats an email differing only in case or whitespace as unchanged', () => {
        expect(checkUserUpdatePolicy(admin, colleague, { email: ' Colleague@X.com ' }).allowed).toBe(true);
    });

    it('allows a user to change their own password', () => {
        expect(allowedUpdate(checkUserUpdatePolicy(plainUser, plainUser, { password: 'new-password-123' })))
            .toEqual({ password: 'new-password-123' });
    });

    it('allows a user to change their own email', () => {
        expect(allowedUpdate(checkUserUpdatePolicy(plainUser, plainUser, { email: 'new@x.com' }))).toEqual({ email: 'new@x.com' });
    });

    it('strips an empty-string password so it never overwrites the stored hash', () => {
        expect(allowedUpdate(checkUserUpdatePolicy(plainUser, plainUser, { firstName: 'x', password: '' }))).toEqual({ firstName: 'x' });
        // also when staff edits another user
        expect(allowedUpdate(checkUserUpdatePolicy(admin, colleague, { password: '' }))).toEqual({});
    });

    it('does not rewrite the email on a case/whitespace-only no-op change', () => {
        expect(allowedUpdate(checkUserUpdatePolicy(plainUser, plainUser, { email: ' User@X.com ', firstName: 'x' }))).toEqual({ firstName: 'x' });
    });

    it('persists a genuine email change in canonical (trimmed, lower-cased) form', () => {
        expect(allowedUpdate(checkUserUpdatePolicy(plainUser, plainUser, { email: '  NEW@X.Com ' }))).toEqual({ email: 'new@x.com' });
    });

    it('denies granting the superadmin role to another user', () => {
        expectDenied(checkUserUpdatePolicy(admin, colleague, { role: Role.Superadmin }));
    });

    it('denies an admin granting themselves the superadmin role', () => {
        expectDenied(checkUserUpdatePolicy(admin, admin, { role: Role.Superadmin }));
    });

    it('allows a superadmin to re-save their own profile with the unchanged superadmin role', () => {
        const superadmin: PolicyUser = { id: 7, role: Role.Superadmin, companyId: 10, email: 'super@example.com' };
        expect(allowedUpdate(checkUserUpdatePolicy(superadmin, superadmin, { role: Role.Superadmin, firstName: 'x' })))
            .toEqual({ firstName: 'x' });
    });

    describe('superadmin targets', () => {
        const superadmin: PolicyUser = { id: 7, role: Role.Superadmin, companyId: 10, email: 'super@example.com' };

        it('denies a same-company admin modifying a superadmin', () => {
            expectDenied(checkUserUpdatePolicy(admin, superadmin, { role: Role.User }));
            expectDenied(checkUserUpdatePolicy(admin, superadmin, { isActive: 0 }));
        });

        it('denies a same-company manager modifying a superadmin', () => {
            expectDenied(checkUserUpdatePolicy(manager, superadmin, { isActive: 0 }));
        });

        it('still allows a superadmin to edit their own profile', () => {
            expect(allowedUpdate(checkUserUpdatePolicy(superadmin, superadmin, { firstName: 'x' }))).toEqual({ firstName: 'x' });
        });
    });
});
