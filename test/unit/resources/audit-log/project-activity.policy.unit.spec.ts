import { Reflector } from '@nestjs/core';
import { Role } from '@tslen-workhub/shared';
import { RESOURCE_POLICY_KEY } from '../../../../src/common/access/access.decorators';
import { Caller } from '../../../../src/common/access/access.types';
import { ProjectAccessInfo } from '../../../../src/resources/task-project/project-access';
import { ProjectActivityPolicy } from '../../../../src/resources/audit-log/project-activity.policy';
import { TaskProjectRepository } from '../../../../src/resources/task-project/task-project.repository';

const user: Caller = { id: 1, role: Role.User, companyId: 1, email: 'u@example.com' };
const admin: Caller = { id: 3, role: Role.Admin, companyId: 1, email: 'a@example.com' };
const superadmin: Caller = { id: 4, role: Role.Superadmin, companyId: null, email: 's@example.com' };

const member = (level: ProjectAccessInfo['level']): ProjectAccessInfo => ({ companyId: 1, isMember: true, level });
const nonMember: ProjectAccessInfo = { companyId: 1, isMember: false, level: null };

function build (info: ProjectAccessInfo | null) {
    const repository = { findAccessInfo: jest.fn().mockResolvedValue(info) } as unknown as jest.Mocked<TaskProjectRepository>;
    return { policy: new ProjectActivityPolicy(repository), repository };
}

// The access evaluator answers 404 when resolve returns null, so a
// non-member never learns the Project exists (403 would tell them).
describe('ProjectActivityPolicy', () => {
    it('is registered for the projectActivity resource', () => {
        expect(new Reflector().get(RESOURCE_POLICY_KEY, ProjectActivityPolicy)).toBe('projectActivity');
    });

    it.each(['read', 'write', 'admin', null] as const)('lets a %s member read the Activity', async (level) => {
        const { policy, repository } = build(member(level));

        const owner = await policy.resolve(7, user);

        expect(repository.findAccessInfo).toHaveBeenCalledWith(7, user.id);
        expect(owner).toEqual(member(level));
        expect(policy.can(user, owner, 'read')).toBe(true);
    });

    it('hides the Project from a non-member of the same Company (resolve null → 404)', async () => {
        const { policy } = build(nonMember);

        await expect(policy.resolve(7, user)).resolves.toBeNull();
    });

    it('hides a missing Project (resolve null → 404)', async () => {
        const { policy } = build(null);

        await expect(policy.resolve(7, user)).resolves.toBeNull();
    });

    it('lets the Company admin read every Project of their Company', async () => {
        const { policy } = build(nonMember);

        await expect(policy.resolve(7, admin)).resolves.toEqual(nonMember);
    });

    it('lets a Superadmin read it, as with every other read', async () => {
        const { policy } = build(nonMember);

        await expect(policy.resolve(7, superadmin)).resolves.toEqual(nonMember);
    });

    it('never allows anything but read', () => {
        const { policy } = build(member('admin'));

        expect(policy.can(user, member('admin'), 'write')).toBe(false);
        expect(policy.can(user, member('admin'), 'delete')).toBe(false);
    });
});
