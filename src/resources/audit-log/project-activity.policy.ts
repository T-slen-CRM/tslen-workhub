import { Injectable } from '@nestjs/common';
import { ResourcePolicyFor } from '../../common/access/access.decorators';
import { AccessAction, Caller, ResourcePolicy } from '../../common/access/access.types';
import { isSuperadmin } from '../../common/access/tenant.util';
import { effectiveProjectLevel, meetsLevel, ProjectAccessInfo } from '../task-project/project-access';
import { TaskProjectRepository } from '../task-project/task-project.repository';

/**
 * A Project's Activity: readable by its members with `read` or higher (a
 * Company admin counts as admin on every Project of their Company).
 * `resolve` returns null for anyone else, so the access evaluator answers
 * 404 and a non-member never learns the Project exists.
 */
@Injectable()
@ResourcePolicyFor('projectActivity')
export class ProjectActivityPolicy implements ResourcePolicy<ProjectAccessInfo> {
    constructor (private readonly repository: TaskProjectRepository) {}

    async resolve (id: number, caller: Caller): Promise<ProjectAccessInfo | null> {
        const info = await this.repository.findAccessInfo(id, caller.id);
        if (!info) {
            return null;
        }
        if (isSuperadmin(caller) || meetsLevel(effectiveProjectLevel(caller, info), 'read')) {
            return info;
        }
        return null;
    }

    can (_caller: Caller, _owner: ProjectAccessInfo, action: AccessAction): boolean {
        return action === 'read';
    }
}
