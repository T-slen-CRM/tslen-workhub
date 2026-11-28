import { Reflector } from '@nestjs/core';
import { Role } from '@tslen-workhub/shared';
import { RESOURCE_POLICY_KEY } from '../../../../src/common/access/access.decorators';
import { AccessAction, Caller, Owner } from '../../../../src/common/access/access.types';
import { CompanyPolicy } from '../../../../src/resources/company/company.policy';
import { CompanyRepository } from '../../../../src/resources/company/company.repository';

const make = (role: Role, companyId: number | null = 1): Caller => ({ id: 1, role, companyId, email: 'u@example.com' });
type Can = (c: Caller, o: Owner, a: AccessAction) => boolean;

function build () {
    const repository = { findOne: jest.fn() } as unknown as jest.Mocked<CompanyRepository>;
    return { policy: new CompanyPolicy(repository), repository };
}

describe('CompanyPolicy', () => {
    it('is registered for the company resource', () => {
        expect(new Reflector().get(RESOURCE_POLICY_KEY, CompanyPolicy)).toBe('company');
    });

    it('resolve returns the company id as owner', async () => {
        const { policy, repository } = build();
        repository.findOne.mockResolvedValue({ id: 3 } as never);
        await expect(policy.resolve(3)).resolves.toEqual({ companyId: 3 });
    });

    it('resolve returns null for a missing company', async () => {
        const { policy, repository } = build();
        repository.findOne.mockResolvedValue(null);
        await expect(policy.resolve(3)).resolves.toBeNull();
    });

    it.each([Role.User, Role.Manager, Role.Admin])('%s may read', (role) => {
        const { policy } = build();
        expect((policy.can as Can)(make(role), { companyId: 1 }, 'read')).toBe(true);
    });

    it.each(['write', 'create', 'delete', 'manage'] as AccessAction[])('admin may %s', (action) => {
        const { policy } = build();
        expect((policy.can as Can)(make(Role.Admin), { companyId: 1 }, action)).toBe(true);
    });

    it.each([Role.User, Role.Manager])('%s may not write', (role) => {
        const { policy } = build();
        expect((policy.can as Can)(make(role), { companyId: 1 }, 'write')).toBe(false);
    });
});
