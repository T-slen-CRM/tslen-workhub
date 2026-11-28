import { Injectable } from '@nestjs/common';
import { ResourcePolicyFor } from '../../common/access/access.decorators';
import { AccessAction, Caller, Owner, ResourcePolicy } from '../../common/access/access.types';
import { UsersRepository } from '../users/users.repository';
import { TaskOwner, TaskPolicy } from './task.policy';
import { TasksRepository } from './tasks.repository';

export interface TaskAttachmentOwner extends Owner {
    /** The owning task's owner; null while the attachment is not yet attached. */
    task: TaskOwner | null;
    /** Whether the resolving caller uploaded the attachment. */
    isUploader: boolean;
}

/**
 * An attached file follows its task (read to view, write for anything
 * else). A file uploaded before its task was saved (taskId null) belongs to
 * its uploader's company and only the uploader may touch it.
 */
@Injectable()
@ResourcePolicyFor('taskAttachment')
export class TaskAttachmentPolicy implements ResourcePolicy<TaskAttachmentOwner> {
    constructor (
        private readonly tasksRepository: TasksRepository,
        private readonly taskPolicy: TaskPolicy,
        private readonly usersRepository: UsersRepository,
    ) {}

    async resolve (id: number, caller: Caller): Promise<TaskAttachmentOwner | null> {
        const row = await this.tasksRepository.findAttachmentAccessRow(id);
        if (!row) {
            return null;
        }
        if (row.taskId !== null) {
            const task = await this.taskPolicy.resolve(row.taskId, caller);
            if (!task) {
                return null;
            }
            return { companyId: task.companyId, task, isUploader: row.uploadedBy === caller.id };
        }

        if (row.uploadedBy === null) {
            return null;
        }
        const uploader = await this.usersRepository.findOneByCondition({
            where: { id: row.uploadedBy },
            select: ['id', 'companyId'],
        } as never);
        if (!uploader) {
            return null;
        }
        return { companyId: uploader.companyId ?? null, task: null, isUploader: row.uploadedBy === caller.id };
    }

    can (caller: Caller, owner: TaskAttachmentOwner, action: AccessAction): boolean {
        if (owner.task) {
            return this.taskPolicy.can(caller, owner.task, action === 'read' ? 'read' : 'write');
        }
        return owner.isUploader;
    }
}
