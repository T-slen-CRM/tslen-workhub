import { Injectable } from '@nestjs/common';
import { ProjectPermissionLevel, Role } from '@tslen-workhub/shared';
import { ResourcePolicyFor } from '../../common/access/access.decorators';
import { AccessAction, Caller, Owner, ResourcePolicy } from '../../common/access/access.types';
import { sameTenant } from '../../common/access/tenant.util';
import { effectiveProjectLevel, meetsLevel, ProjectAccessInfo } from '../task-project/project-access';
import { TaskProjectRepository } from '../task-project/task-project.repository';
import { UsersRepository } from '../users/users.repository';
import { TasksRepository } from './tasks.repository';

export interface TaskOwner extends Owner {
    projectId: number | null;
    /** The resolving caller's membership level on the task's project (null: not a member / projectless). */
    projectLevel: ProjectPermissionLevel | null;
    projectless: boolean;
    /** Whether the resolving caller created or is assigned to the task. */
    isCreatorOrAssignee: boolean;
}

/**
 * A project task follows the project's levels (read to view, write to
 * edit/delete/create). A projectless task belongs to its creator's company
 * and is visible to its creator and assignees only, plus that company's admin.
 */
@Injectable()
@ResourcePolicyFor('task')
export class TaskPolicy implements ResourcePolicy<TaskOwner> {
    constructor (
        private readonly tasksRepository: TasksRepository,
        private readonly taskProjectRepository: TaskProjectRepository,
        private readonly usersRepository: UsersRepository,
    ) {}

    async resolve (id: number, caller: Caller): Promise<TaskOwner | null> {
        const row = await this.tasksRepository.findAccessRow(id);
        if (!row) {
            return null;
        }
        if (row.projectId !== null) {
            return this.projectOwner(row.projectId, caller);
        }

        const creatorId = Number(row.createdBy);
        if (row.createdBy === null || !Number.isInteger(creatorId) || creatorId <= 0) {
            return null;
        }
        const creator = await this.usersRepository.findOneByCondition({
            where: { id: creatorId },
            select: ['id', 'companyId'],
        } as never);
        if (!creator) {
            return null;
        }
        return {
            companyId: creator.companyId ?? null,
            projectId: null,
            projectLevel: null,
            projectless: true,
            isCreatorOrAssignee: creatorId === caller.id || row.assigneeIds.includes(caller.id),
        };
    }

    async resolveCreate (body: Record<string, unknown>, caller: Caller): Promise<TaskOwner | null> {
        const raw = body.projectId;
        if (raw !== undefined && raw !== null) {
            // A numeric string would still be saved into that project, so it
            // is checked as one; anything that is not a positive id is unknown.
            const projectId = typeof raw === 'number' || typeof raw === 'string' ? Number(raw) : NaN;
            if (!Number.isInteger(projectId) || projectId <= 0 || (typeof raw === 'string' && raw.trim() === '')) {
                return null;
            }
            return this.projectOwner(projectId, caller);
        }
        return {
            companyId: caller.companyId,
            projectId: null,
            projectLevel: null,
            projectless: true,
            isCreatorOrAssignee: true,
        };
    }

    can (caller: Caller, owner: TaskOwner, action: AccessAction): boolean {
        if (action === 'manage') {
            return false;
        }
        if (owner.projectless) {
            const companyAdmin = caller.role === Role.Admin && sameTenant(caller, owner);
            return owner.isCreatorOrAssignee || companyAdmin;
        }
        const info: ProjectAccessInfo = {
            companyId: owner.companyId,
            isMember: owner.projectLevel !== null,
            level: owner.projectLevel,
        };
        return meetsLevel(effectiveProjectLevel(caller, info), action === 'read' ? 'read' : 'write');
    }

    private async projectOwner (projectId: number, caller: Caller): Promise<TaskOwner | null> {
        const info = await this.taskProjectRepository.findAccessInfo(projectId, caller.id);
        if (!info) {
            return null;
        }
        return {
            companyId: info.companyId,
            projectId,
            projectLevel: info.isMember ? (info.level ?? 'write') : null,
            projectless: false,
            isCreatorOrAssignee: false,
        };
    }
}
