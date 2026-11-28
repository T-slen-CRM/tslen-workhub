import { Reflector } from '@nestjs/core';
import { Role } from '@tslen-workhub/shared';
import { RESOURCE_POLICY_KEY } from '../../../../src/common/access/access.decorators';
import { AccessAction, Caller, Owner } from '../../../../src/common/access/access.types';
import { CompanyDaysOffRulesPolicy } from '../../../../src/resources/company-days-off-rules/company-days-off-rules.policy';
import { CompanyDaysOffRulesRepository } from '../../../../src/resources/company-days-off-rules/company-days-off-rules.repository';

const make = (role: Role, companyId: number | null = 1): Caller => ({ id: 1, role, companyId, email: 'u@example.com' });
type Can = (c: Caller, o: Owner, a: AccessAction) => boolean;

function build () {
    const repository = { findOne: jest.fn() } as unknown as jest.Mocked<CompanyDaysOffRulesRepository>;
    return { policy: new CompanyDaysOffRulesPolicy(repository), repository };
}

describe('CompanyDaysOffRulesPolicy', () => {
    it('is registered for the companyDaysOffRules resource', () => {
        expect(new Reflector().get(RESOURCE_POLICY_KEY, CompanyDaysOffRulesPolicy)).toBe('companyDaysOffRules');
    });

    it('resolve returns the row company as owner', async () => {
        const { policy, repository } = build();
        repository.findOne.mockResolvedValue({ id: 5, companyId: 3 } as never);
        await expect(policy.resolve(5)).resolves.toEqual({ companyId: 3 });
    });

    it('resolve returns null for a missing row', async () => {
        const { policy, repository } = build();
        repository.findOne.mockResolvedValue(null);
        await expect(policy.resolve(5)).resolves.toBeNull();
    });

    it.each([Role.User, Role.Manager, Role.Admin])('%s may read', (role) => {
        const { policy } = build();
        expect((policy.can as Can)(make(role), { companyId: 1 }, 'read')).toBe(true);
    });

    it('admin may write', () => {
        const { policy } = build();
        expect((policy.can as Can)(make(Role.Admin), { companyId: 1 }, 'write')).toBe(true);
    });

    it.each([Role.User, Role.Manager])('same-company %s may not write', (role) => {
        const { policy } = build();
        expect((policy.can as Can)(make(role), { companyId: 1 }, 'write')).toBe(false);
    });
});
