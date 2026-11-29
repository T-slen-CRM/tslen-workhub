import { Role } from '@tslen-workhub/shared';
import { Caller } from '../../../../src/common/access/access.types';
import { EventOwner, EventPolicy } from '../../../../src/resources/events-by-user/event.policy';
import { EventsByUserRepository } from '../../../../src/resources/events-by-user/events-by-user.repository';

const caller = (role: Role, id = 1): Caller => ({ id, role, companyId: 1, email: 'c@example.com' });
const owner: EventOwner = { companyId: 1, userId: 2 };

describe('EventPolicy', () => {
    const repository = { findOwner: jest.fn() };
    const policy = new EventPolicy(repository as unknown as EventsByUserRepository);

    it('resolve: owner user and their Company, null when unknown', async () => {
        repository.findOwner.mockResolvedValueOnce({ userId: 2, companyId: 1 }).mockResolvedValueOnce(null);
        await expect(policy.resolve(5)).resolves.toEqual({ userId: 2, companyId: 1 });
        await expect(policy.resolve(6)).resolves.toBeNull();
        expect(repository.findOwner).toHaveBeenCalledWith(5);
    });

    it.each(['read', 'write', 'delete'] as const)('%s: the owner may', (action) => {
        expect(policy.can(caller(Role.User, 2), owner, action)).toBe(true);
    });

    it.each(['read', 'write', 'delete'] as const)('%s: a colleague may not', (action) => {
        expect(policy.can(caller(Role.User, 3), owner, action)).toBe(false);
    });

    it.each(['read', 'write', 'delete'] as const)('%s: same-Company Staff may', (action) => {
        expect(policy.can(caller(Role.Manager, 3), owner, action)).toBe(true);
        expect(policy.can(caller(Role.Admin, 3), owner, action)).toBe(true);
    });

    it('create: anyone (the event is always created for the caller)', () => {
        expect(policy.can(caller(Role.User), { companyId: 1 } as EventOwner, 'create')).toBe(true);
    });
});
