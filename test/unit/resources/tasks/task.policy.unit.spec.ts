import { Reflector } from '@nestjs/core';
import { Role } from '@tslen-workhub/shared';
import { RESOURCE_POLICY_KEY } from '../../../../src/common/access/access.decorators';
import { Caller } from '../../../../src/common/access/access.types';
import { TaskOwner, TaskPolicy } from '../../../../src/resources/tasks/task.policy';
import { TasksRepository } from '../../../../src/resources/tasks/tasks.repository';
import { TaskProjectRepository } from '../../../../src/resources/task-project/task-project.repository';
import { UsersRepository } from '../../../../src/resources/users/users.repository';

const user: Caller = { id: 12, role: Role.User, companyId: 1, email: 'u@example.com' };
const other: Caller = { id: 13, role: Role.User, companyId: 1, email: 'o@example.com' };
const admin: Caller = { id: 3, role: Role.Admin, companyId: 1, email: 'a@example.com' };

const projectOwner = (projectLevel: TaskOwner['projectLevel']): TaskOwner => ({
    companyId: 1, projectId: 7, projectLevel, projectless: false, isCreatorOrAssignee: false,
});
const projectlessOwner = (isCreatorOrAssignee: boolean): TaskOwner => ({
    companyId: 1, projectId: null, projectLevel: null, projectless: true, isCreatorOrAssignee,
});

function build () {
    const tasksRepository = { findAccessRow: jest.fn() } as unknown as jest.Mocked<TasksRepository>;
    const taskProjectRepository = { findAccessInfo: jest.fn() } as unknown as jest.Mocked<TaskProjectRepository>;
    const usersRepository = { findOneByCondition: jest.fn() } as unknown as jest.Mocked<UsersRepository>;
    const policy = new TaskPolicy(tasksRepository, taskProjectRepository, usersRepository);
    return { policy, tasksRepository, taskProjectRepository, usersRepository };
}

describe('TaskPolicy', () => {
    it('is registered for the task resource', () => {
        expect(new Reflector().get(RESOURCE_POLICY_KEY, TaskPolicy)).toBe('task');
    });

    describe('resolve', () => {
        it('returns null for an unknown task', async () => {
            const { policy, tasksRepository } = build();
            tasksRepository.findAccessRow.mockResolvedValue(null);
            await expect(policy.resolve(5, user)).resolves.toBeNull();
        });

        it('takes the owner of a project task from the project access info', async () => {
            const { policy, tasksRepository, taskProjectRepository } = build();
            tasksRepository.findAccessRow.mockResolvedValue({ projectId: 7, createdBy: '99', assigneeIds: [] });
            taskProjectRepository.findAccessInfo.mockResolvedValue({ companyId: 1, isMember: true, level: 'read' });

            await expect(policy.resolve(5, user)).resolves.toEqual(projectOwner('read'));
            expect(taskProjectRepository.findAccessInfo).toHaveBeenCalledWith(7, user.id);
        });

        it('counts a member row with a null level as write', async () => {
            const { policy, tasksRepository, taskProjectRepository } = build();
            tasksRepository.findAccessRow.mockResolvedValue({ projectId: 7, createdBy: null, assigneeIds: [] });
            taskProjectRepository.findAccessInfo.mockResolvedValue({ companyId: 1, isMember: true, level: null });

            await expect(policy.resolve(5, user)).resolves.toEqual(projectOwner('write'));
        });

        it('returns null when the task points at a missing project', async () => {
            const { policy, tasksRepository, taskProjectRepository } = build();
            tasksRepository.findAccessRow.mockResolvedValue({ projectId: 7, createdBy: '12', assigneeIds: [] });
            taskProjectRepository.findAccessInfo.mockResolvedValue(null);
            await expect(policy.resolve(5, user)).resolves.toBeNull();
        });

        it('owns a projectless task by its creator\'s company', async () => {
            const { policy, tasksRepository, usersRepository } = build();
            tasksRepository.findAccessRow.mockResolvedValue({ projectId: null, createdBy: '12', assigneeIds: [] });
            usersRepository.findOneByCondition.mockResolvedValue({ id: 12, companyId: 1 } as never);

            await expect(policy.resolve(5, user)).resolves.toEqual(projectlessOwner(true));
            await expect(policy.resolve(5, other)).resolves.toEqual(projectlessOwner(false));
        });

        it('marks an assignee of a projectless task', async () => {
            const { policy, tasksRepository, usersRepository } = build();
            tasksRepository.findAccessRow.mockResolvedValue({ projectId: null, createdBy: '12', assigneeIds: [13] });
            usersRepository.findOneByCondition.mockResolvedValue({ id: 12, companyId: 1 } as never);

            await expect(policy.resolve(5, other)).resolves.toEqual(projectlessOwner(true));
        });

        it('returns null for a projectless task without a numeric creator', async () => {
            const { policy, tasksRepository, usersRepository } = build();
            tasksRepository.findAccessRow.mockResolvedValue({ projectId: null, createdBy: 'someone', assigneeIds: [12] });
            await expect(policy.resolve(5, user)).resolves.toBeNull();
            tasksRepository.findAccessRow.mockResolvedValue({ projectId: null, createdBy: null, assigneeIds: [12] });
            await expect(policy.resolve(5, user)).resolves.toBeNull();
            expect(usersRepository.findOneByCondition).not.toHaveBeenCalled();
        });

        it('returns null for a projectless task whose creator no longer exists', async () => {
            const { policy, tasksRepository, usersRepository } = build();
            tasksRepository.findAccessRow.mockResolvedValue({ projectId: null, createdBy: '12', assigneeIds: [] });
            usersRepository.findOneByCondition.mockResolvedValue(null);
            await expect(policy.resolve(5, user)).resolves.toBeNull();
        });
    });

    describe('resolveCreate', () => {
        it('uses the target project for a body with a projectId', async () => {
            const { policy, taskProjectRepository } = build();
            taskProjectRepository.findAccessInfo.mockResolvedValue({ companyId: 1, isMember: true, level: 'read' });

            await expect(policy.resolveCreate({ projectId: 7 }, user)).resolves.toEqual(projectOwner('read'));
            expect(taskProjectRepository.findAccessInfo).toHaveBeenCalledWith(7, user.id);
        });

        it('returns null when the target project does not exist', async () => {
            const { policy, taskProjectRepository } = build();
            taskProjectRepository.findAccessInfo.mockResolvedValue(null);
            await expect(policy.resolveCreate({ projectId: 7 }, user)).resolves.toBeNull();
        });

        it('makes a projectless create owned by the caller\'s company', async () => {
            const { policy, taskProjectRepository } = build();
            await expect(policy.resolveCreate({ title: 'x' }, user)).resolves.toEqual(projectlessOwner(true));
            await expect(policy.resolveCreate({ projectId: null }, user)).resolves.toEqual(projectlessOwner(true));
            expect(taskProjectRepository.findAccessInfo).not.toHaveBeenCalled();
        });

        it('checks a numeric-string projectId as that project, not as projectless', async () => {
            const { policy, taskProjectRepository } = build();
            taskProjectRepository.findAccessInfo.mockResolvedValue({ companyId: 1, isMember: true, level: 'read' });

            await expect(policy.resolveCreate({ projectId: '7' }, user)).resolves.toEqual(projectOwner('read'));
            expect(taskProjectRepository.findAccessInfo).toHaveBeenCalledWith(7, user.id);
        });

        it('returns null for a projectId that is not a positive id', async () => {
            const { policy, taskProjectRepository } = build();
            for (const projectId of [0, -1, 1.5, 'abc', '', {}, true]) {
                await expect(policy.resolveCreate({ projectId }, user)).resolves.toBeNull();
            }
            expect(taskProjectRepository.findAccessInfo).not.toHaveBeenCalled();
        });
    });

    describe('can', () => {
        it('read member can read but not write', () => {
            const { policy } = build();
            expect(policy.can(user, projectOwner('read'), 'read')).toBe(true);
            expect(policy.can(user, projectOwner('read'), 'write')).toBe(false);
            expect(policy.can(user, projectOwner('read'), 'delete')).toBe(false);
        });

        it('write member can write and delete', () => {
            const { policy } = build();
            expect(policy.can(user, projectOwner('write'), 'write')).toBe(true);
            expect(policy.can(user, projectOwner('write'), 'delete')).toBe(true);
        });

        it('non-member cannot read a project task', () => {
            const { policy } = build();
            expect(policy.can(user, projectOwner(null), 'read')).toBe(false);
        });

        it('company admin can write a project task without membership', () => {
            const { policy } = build();
            expect(policy.can(admin, projectOwner(null), 'write')).toBe(true);
            expect(policy.can(admin, projectOwner(null), 'delete')).toBe(true);
        });

        it('projectless: creator can write, another same-company user cannot read', () => {
            const { policy } = build();
            expect(policy.can(user, projectlessOwner(true), 'write')).toBe(true);
            expect(policy.can(user, projectlessOwner(true), 'delete')).toBe(true);
            expect(policy.can(other, projectlessOwner(false), 'read')).toBe(false);
            expect(policy.can(other, projectlessOwner(false), 'write')).toBe(false);
        });

        it('projectless: a company admin of the same company can read and write', () => {
            const { policy } = build();
            expect(policy.can(admin, projectlessOwner(false), 'read')).toBe(true);
            expect(policy.can(admin, projectlessOwner(false), 'write')).toBe(true);
            expect(policy.can(admin, { ...projectlessOwner(false), companyId: 2 }, 'write')).toBe(false);
        });

        it('create into a project needs write', () => {
            const { policy } = build();
            expect(policy.can(user, projectOwner('read'), 'create')).toBe(false);
            expect(policy.can(user, projectOwner('write'), 'create')).toBe(true);
        });

        it('projectless create is allowed', () => {
            const { policy } = build();
            expect(policy.can(user, projectlessOwner(true), 'create')).toBe(true);
        });

        it('superadmin writes (evaluated as company admin) are allowed on project tasks', () => {
            const { policy } = build();
            const asAdmin: Caller = { id: 1, role: Role.Admin, companyId: 1, email: 's@example.com' };
            expect(policy.can(asAdmin, projectOwner(null), 'write')).toBe(true);
        });

        it('denies manage', () => {
            const { policy } = build();
            expect(policy.can(user, projectOwner('admin'), 'manage')).toBe(false);
        });
    });
});
