import { Role } from '@tslen-workhub/shared';
import { Caller } from '../../../../src/common/access/access.types';
import { UserGroupPolicy } from '../../../../src/resources/user-group/user-group.policy';
import { UserGroupRepository } from '../../../../src/resources/user-group/user-group.repository';

const caller = (role: Role): Caller => ({ id: 1, role, companyId: 4, email: 'c@example.com' });

describe('UserGroupPolicy', () => {
    const repository = { findOne: jest.fn() };
    const policy = new UserGroupPolicy(repository as unknown as UserGroupRepository);

    it('resolve: the group\'s Company, null when unknown', async () => {
        repository.findOne.mockResolvedValueOnce({ id: 1, companyId: 4 }).mockResolvedValueOnce(null);
        await expect(policy.resolve(1)).resolves.toEqual({ companyId: 4 });
        await expect(policy.resolve(2)).resolves.toBeNull();
    });

    it('anyone in the Company reads; only Staff create, change or delete', () => {
        expect(policy.can(caller(Role.User), { companyId: 4 }, 'read')).toBe(true);
        for (const action of ['create', 'write', 'delete'] as const) {
            expect(policy.can(caller(Role.User), { companyId: 4 }, action)).toBe(false);
            expect(policy.can(caller(Role.Manager), { companyId: 4 }, action)).toBe(true);
        }
    });
});
