import { Injectable } from '@nestjs/common';
import { ResourcePolicyFor } from '../../common/access/access.decorators';
import { AccessAction, Caller, ResourcePolicy } from '../../common/access/access.types';
import { effectiveProjectLevel, meetsLevel, ProjectAccessInfo } from './project-access';
import { TaskProjectRepository } from './task-project.repository';

@Injectable()
@ResourcePolicyFor('taskProject')
export class TaskProjectPolicy implements ResourcePolicy<ProjectAccessInfo> {
    constructor (private readonly repository: TaskProjectRepository) {}

    resolve (id: number, caller: Caller): Promise<ProjectAccessInfo | null> {
        return this.repository.findAccessInfo(id, caller.id);
    }

    can (caller: Caller, owner: ProjectAccessInfo, action: AccessAction): boolean {
        if (action === 'create') {
            return caller.companyId !== null;
        }
        const level = effectiveProjectLevel(caller, owner);
        // 'write' covers PATCH (the phase reorder; the write sanitizer limits a
        // non-admin to that); delete and member management stay admin-only.
        const required = action === 'read' ? 'read' : action === 'write' ? 'write' : 'admin';
        return meetsLevel(level, required);
    }
}
