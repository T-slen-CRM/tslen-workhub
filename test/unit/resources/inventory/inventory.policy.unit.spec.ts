import { Reflector } from '@nestjs/core';
import { Role } from '@tslen-workhub/shared';
import { RESOURCE_POLICY_KEY } from '../../../../src/common/access/access.decorators';
import { AccessAction, Caller, Owner } from '../../../../src/common/access/access.types';
import { InventoryPolicy } from '../../../../src/resources/inventory/inventory.policy';
import { InventoryRepository } from '../../../../src/resources/inventory/inventory.repository';

const make = (role: Role, companyId: number | null = 1): Caller => ({ id: 1, role, companyId, email: 'u@example.com' });

function build () {
    const repository = { findOne: jest.fn() } as unknown as jest.Mocked<InventoryRepository>;
    return { policy: new InventoryPolicy(repository), repository };
}

describe('InventoryPolicy', () => {
    it('is registered for the inventory resource', () => {
        expect(new Reflector().get(RESOURCE_POLICY_KEY, InventoryPolicy)).toBe('inventory');
    });

    it('resolve returns the item company', async () => {
        const { policy, repository } = build();
        repository.findOne.mockResolvedValue({ id: 5, companyId: 2 } as never);
        await expect(policy.resolve(5)).resolves.toEqual({ companyId: 2 });
    });

    it('resolve returns null for a missing item', async () => {
        const { policy, repository } = build();
        repository.findOne.mockResolvedValue(null);
        await expect(policy.resolve(5)).resolves.toBeNull();
    });

    it.each(['read', 'write', 'create', 'delete', 'manage'] as AccessAction[])('admin and manager may %s', (action) => {
        const { policy } = build();
        expect((policy.can as (c: Caller, o: Owner, a: AccessAction) => boolean)(make(Role.Admin), { companyId: 1 }, action)).toBe(true);
        expect((policy.can as (c: Caller, o: Owner, a: AccessAction) => boolean)(make(Role.Manager), { companyId: 1 }, action)).toBe(true);
    });

    it.each(['read', 'write', 'create'] as AccessAction[])('a plain user may not %s', (action) => {
        const { policy } = build();
        expect((policy.can as (c: Caller, o: Owner, a: AccessAction) => boolean)(make(Role.User), { companyId: 1 }, action)).toBe(false);
    });
});
