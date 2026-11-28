import { Reflector } from '@nestjs/core';
import { Role } from '@tslen-workhub/shared';
import { RESOURCE_POLICY_KEY } from '../../../../src/common/access/access.decorators';
import { Caller } from '../../../../src/common/access/access.types';
import { ProjectAccessInfo } from '../../../../src/resources/task-project/project-access';
import { TaskProjectPolicy } from '../../../../src/resources/task-project/task-project.policy';
import { TaskProjectRepository } from '../../../../src/resources/task-project/task-project.repository';

const user: Caller = { id: 1, role: Role.User, companyId: 1, email: 'u@example.com' };
const admin: Caller = { id: 3, role: Role.Admin, companyId: 1, email: 'a@example.com' };
const noCompany: Caller = { id: 5, role: Role.User, companyId: null, email: 'n@example.com' };

const member = (level: ProjectAccessInfo['level']): ProjectAccessInfo => ({ companyId: 1, isMember: true, level });
const nonMember: ProjectAccessInfo = { companyId: 1, isMember: false, level: null };

function build () {
    const repository = { findAccessInfo: jest.fn() } as unknown as jest.Mocked<TaskProjectRepository>;
    return { policy: new TaskProjectPolicy(repository), repository };
}

describe('TaskProjectPolicy', () => {
    it('is registered for the taskProject resource', () => {
        expect(new Reflector().get(RESOURCE_POLICY_KEY, TaskProjectPolicy)).toBe('taskProject');
    });

    it('resolve loads access info for the caller', async () => {
        const { policy, repository } = build();
        repository.findAccessInfo.mockResolvedValue(member('read'));
        await expect(policy.resolve(7, user)).resolves.toEqual(member('read'));
        expect(repository.findAccessInfo).toHaveBeenCalledWith(7, user.id);
    });

    it('resolve returns null when the project is missing', async () => {
        const { policy, repository } = build();
        repository.findAccessInfo.mockResolvedValue(null);
        await expect(policy.resolve(7, user)).resolves.toBeNull();
    });

    it('write member can read and write (phase reorder) but cannot delete or manage', () => {
        const { policy } = build();
        expect(policy.can(user, member('write'), 'read')).toBe(true);
        expect(policy.can(user, member('write'), 'write')).toBe(true);
        expect(policy.can(user, member(null), 'write')).toBe(true);
        expect(policy.can(user, member('write'), 'delete')).toBe(false);
        expect(policy.can(user, member('write'), 'manage')).toBe(false);
    });

    it('read member cannot write, delete or manage', () => {
        const { policy } = build();
        expect(policy.can(user, member('read'), 'write')).toBe(false);
        expect(policy.can(user, member('read'), 'delete')).toBe(false);
        expect(policy.can(user, member('read'), 'manage')).toBe(false);
    });

    it('read member can read', () => {
        const { policy } = build();
        expect(policy.can(user, member('read'), 'read')).toBe(true);
    });

    it('admin member can manage, delete and write', () => {
        const { policy } = build();
        expect(policy.can(user, member('admin'), 'manage')).toBe(true);
        expect(policy.can(user, member('admin'), 'delete')).toBe(true);
        expect(policy.can(user, member('admin'), 'write')).toBe(true);
    });

    it('non-member cannot read', () => {
        const { policy } = build();
        expect(policy.can(user, nonMember, 'read')).toBe(false);
    });

    it('company admin can delete a project they are not a member of', () => {
        const { policy } = build();
        expect(policy.can(admin, nonMember, 'delete')).toBe(true);
    });

    it('create requires a company', () => {
        const { policy } = build();
        expect(policy.can(user, { companyId: 1 } as ProjectAccessInfo, 'create')).toBe(true);
        expect(policy.can(noCompany, { companyId: null } as ProjectAccessInfo, 'create')).toBe(false);
    });
});
