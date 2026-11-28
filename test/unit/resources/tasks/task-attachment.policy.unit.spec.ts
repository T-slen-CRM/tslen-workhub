import { Reflector } from '@nestjs/core';
import { Role } from '@tslen-workhub/shared';
import { RESOURCE_POLICY_KEY } from '../../../../src/common/access/access.decorators';
import { Caller } from '../../../../src/common/access/access.types';
import {
    TaskAttachmentOwner,
    TaskAttachmentPolicy,
} from '../../../../src/resources/tasks/task-attachment.policy';
import { TaskOwner, TaskPolicy } from '../../../../src/resources/tasks/task.policy';
import { TasksRepository } from '../../../../src/resources/tasks/tasks.repository';
import { UsersRepository } from '../../../../src/resources/users/users.repository';

const user: Caller = { id: 12, role: Role.User, companyId: 1, email: 'u@example.com' };
const other: Caller = { id: 13, role: Role.User, companyId: 1, email: 'o@example.com' };

const taskOwner = (projectLevel: TaskOwner['projectLevel']): TaskOwner => ({
    companyId: 1, projectId: 7, projectLevel, projectless: false, isCreatorOrAssignee: false,
});

function build () {
    const tasksRepository = { findAttachmentAccessRow: jest.fn() } as unknown as jest.Mocked<TasksRepository>;
    const taskPolicy = { resolve: jest.fn(), can: jest.fn() } as unknown as jest.Mocked<TaskPolicy>;
    const usersRepository = { findOneByCondition: jest.fn() } as unknown as jest.Mocked<UsersRepository>;
    const policy = new TaskAttachmentPolicy(tasksRepository, taskPolicy, usersRepository);
    return { policy, tasksRepository, taskPolicy, usersRepository };
}

describe('TaskAttachmentPolicy', () => {
    it('is registered for the taskAttachment resource', () => {
        expect(new Reflector().get(RESOURCE_POLICY_KEY, TaskAttachmentPolicy)).toBe('taskAttachment');
    });

    describe('resolve', () => {
        it('returns null for an unknown attachment', async () => {
            const { policy, tasksRepository } = build();
            tasksRepository.findAttachmentAccessRow.mockResolvedValue(null);
            await expect(policy.resolve(4, user)).resolves.toBeNull();
        });

        it('takes an attached row\'s owner from its task', async () => {
            const { policy, tasksRepository, taskPolicy } = build();
            tasksRepository.findAttachmentAccessRow.mockResolvedValue({ taskId: 5, uploadedBy: 99 });
            taskPolicy.resolve.mockResolvedValue(taskOwner('write'));

            await expect(policy.resolve(4, user)).resolves.toEqual({
                companyId: 1, task: taskOwner('write'), isUploader: false,
            });
            expect(taskPolicy.resolve).toHaveBeenCalledWith(5, user);
        });

        it('returns null when the attached task cannot be resolved', async () => {
            const { policy, tasksRepository, taskPolicy } = build();
            tasksRepository.findAttachmentAccessRow.mockResolvedValue({ taskId: 5, uploadedBy: 12 });
            taskPolicy.resolve.mockResolvedValue(null);
            await expect(policy.resolve(4, user)).resolves.toBeNull();
        });

        it('owns an unattached row by its uploader\'s company', async () => {
            const { policy, tasksRepository, usersRepository } = build();
            tasksRepository.findAttachmentAccessRow.mockResolvedValue({ taskId: null, uploadedBy: 12 });
            usersRepository.findOneByCondition.mockResolvedValue({ id: 12, companyId: 1 } as never);

            await expect(policy.resolve(4, user)).resolves.toEqual({ companyId: 1, task: null, isUploader: true });
            await expect(policy.resolve(4, other)).resolves.toEqual({ companyId: 1, task: null, isUploader: false });
        });

        it('returns null for an unattached row with no uploader', async () => {
            const { policy, tasksRepository, usersRepository } = build();
            tasksRepository.findAttachmentAccessRow.mockResolvedValue({ taskId: null, uploadedBy: null });
            await expect(policy.resolve(4, user)).resolves.toBeNull();
            expect(usersRepository.findOneByCondition).not.toHaveBeenCalled();
        });

        it('returns null for an unattached row whose uploader no longer exists', async () => {
            const { policy, tasksRepository, usersRepository } = build();
            tasksRepository.findAttachmentAccessRow.mockResolvedValue({ taskId: null, uploadedBy: 12 });
            usersRepository.findOneByCondition.mockResolvedValue(null);
            await expect(policy.resolve(4, user)).resolves.toBeNull();
        });
    });

    describe('can', () => {
        it('unattached: the uploader can delete', () => {
            const { policy } = build();
            const owner: TaskAttachmentOwner = { companyId: 1, task: null, isUploader: true };
            expect(policy.can(user, owner, 'delete')).toBe(true);
        });

        it('unattached: another user cannot delete', () => {
            const { policy } = build();
            const owner: TaskAttachmentOwner = { companyId: 1, task: null, isUploader: false };
            expect(policy.can(other, owner, 'delete')).toBe(false);
        });

        it('attached: follows task write', () => {
            const { policy, taskPolicy } = build();
            const owner: TaskAttachmentOwner = { companyId: 1, task: taskOwner('read'), isUploader: true };

            taskPolicy.can.mockReturnValue(false);
            expect(policy.can(user, owner, 'delete')).toBe(false);
            expect(taskPolicy.can).toHaveBeenLastCalledWith(user, owner.task, 'write');

            taskPolicy.can.mockReturnValue(true);
            expect(policy.can(user, owner, 'delete')).toBe(true);
        });
    });
});
