import { Reflector } from '@nestjs/core';
import { Role } from '@tslen-workhub/shared';
import { RESOURCE_POLICY_KEY } from '../../../../src/common/access/access.decorators';
import { AccessAction, Caller } from '../../../../src/common/access/access.types';
import { JobPositionPolicy } from '../../../../src/resources/job-position/job-position.policy';
import { JobPositionRepository } from '../../../../src/resources/job-position/job-position.repository';

const make = (role: Role): Caller => ({ id: 1, role, companyId: 1, email: 'u@example.com' });

function build () {
    const repository = { findOne: jest.fn() } as unknown as jest.Mocked<JobPositionRepository>;
    return { policy: new JobPositionPolicy(repository), repository };
}

describe('JobPositionPolicy', () => {
    it('is registered for the jobPosition resource', () => {
        expect(new Reflector().get(RESOURCE_POLICY_KEY, JobPositionPolicy)).toBe('jobPosition');
    });

    it('resolve returns the position company (null stays null)', async () => {
        const { policy, repository } = build();
        repository.findOne.mockResolvedValueOnce({ id: 5, companyId: 2 } as never);
        await expect(policy.resolve(5)).resolves.toEqual({ companyId: 2 });
        repository.findOne.mockResolvedValueOnce({ id: 6, companyId: null } as never);
        await expect(policy.resolve(6)).resolves.toEqual({ companyId: null });
    });

    it('resolve returns null for a missing position', async () => {
        const { policy, repository } = build();
        repository.findOne.mockResolvedValue(null);
        await expect(policy.resolve(5)).resolves.toBeNull();
    });

    it.each(['create', 'write', 'delete'] as AccessAction[])('admin and manager may %s', (action) => {
        const { policy } = build();
        expect(policy.can(make(Role.Admin), { companyId: 1 }, action)).toBe(true);
        expect(policy.can(make(Role.Manager), { companyId: 1 }, action)).toBe(true);
    });

    it.each(['create', 'write', 'delete'] as AccessAction[])('a plain user may not %s', (action) => {
        const { policy } = build();
        expect(policy.can(make(Role.User), { companyId: 1 }, action)).toBe(false);
    });

    it('any role may read', () => {
        const { policy } = build();
        expect(policy.can(make(Role.User), { companyId: 1 }, 'read')).toBe(true);
    });
});
