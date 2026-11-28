import { Injectable, Logger } from '@nestjs/common';
import { ProjectPermissionLevel } from '@tslen-workhub/shared';
import { ResourcePolicyFor } from '../../common/access/access.decorators';
import { AccessAction, Caller, Owner, ResourcePolicy } from '../../common/access/access.types';
import { effectiveProjectLevel, meetsLevel } from '../task-project/project-access';
import { TaskProjectRepository } from '../task-project/task-project.repository';
import { referencedProjectIds } from './task-phase-write.sanitizer';
import { TaskPhaseRepository } from './task-phase.repository';

export interface PhaseOwner extends Owner {
    /** The resolving caller's membership level, one per project linked via projectPhasesRelation (null: not a member). */
    levels: (ProjectPermissionLevel | null)[];
}

/**
 * A phase belongs to the projects it is linked to via projectPhasesRelation
 * (never phase.taskProjectId). Read needs read on some project; write and
 * delete need write on every project; create needs write on every project
 * the body links and at least one of them.
 */
@Injectable()
@ResourcePolicyFor('taskPhase')
export class TaskPhasePolicy implements ResourcePolicy<PhaseOwner> {
    private readonly logger = new Logger(TaskPhasePolicy.name);

    constructor (
        private readonly phaseRepository: TaskPhaseRepository,
        private readonly projectRepository: TaskProjectRepository,
    ) {}

    async resolve (id: number, caller: Caller): Promise<PhaseOwner | null> {
        const projectIds = await this.phaseRepository.findProjectIds(id);
        if (projectIds.length === 0) {
            return null;
        }
        const owner = await this.ownerOf(projectIds, caller);
        if (owner === 'mixed') {
            this.logger.warn(`taskPhase ${id} is linked to projects of more than one company`);
            return null;
        }
        return owner;
    }

    async resolveCreate (body: Record<string, unknown>, caller: Caller): Promise<PhaseOwner | null> {
        const raw = body.projectPhasesRelations;
        if (raw === undefined || raw === null || (Array.isArray(raw) && raw.length === 0)) {
            return { companyId: caller.companyId, levels: [] };
        }
        if (!Array.isArray(raw)) {
            return null;
        }
        const projectIds = referencedProjectIds(body);
        // Every entry must name a valid project; anything else is unknown.
        if (projectIds.length === 0 || raw.some((entry) => !isValidEntry(entry))) {
            return null;
        }
        const owner = await this.ownerOf(projectIds, caller);
        return owner === 'mixed' ? null : owner;
    }

    can (caller: Caller, owner: PhaseOwner, action: AccessAction): boolean {
        if (action === 'manage' || owner.levels.length === 0) {
            return false;
        }
        const levels = owner.levels.map((level) => effectiveProjectLevel(caller, {
            companyId: owner.companyId,
            isMember: level !== null,
            level,
        }));
        if (action === 'read') {
            return levels.some((level) => meetsLevel(level, 'read'));
        }
        return levels.every((level) => meetsLevel(level, 'write'));
    }

    private async ownerOf (projectIds: number[], caller: Caller): Promise<PhaseOwner | 'mixed' | null> {
        const infos = await Promise.all(projectIds.map((projectId) => this.projectRepository.findAccessInfo(projectId, caller.id)));
        if (infos.some((info) => !info)) {
            return null;
        }
        const companies = new Set(infos.map((info) => info.companyId));
        if (companies.size !== 1) {
            return 'mixed';
        }
        return {
            companyId: infos[0].companyId,
            levels: infos.map((info) => (info.isMember ? (info.level ?? 'write') : null)),
        };
    }
}

function isValidEntry (entry: unknown): boolean {
    return referencedProjectIds({ projectPhasesRelations: [entry] }).length === 1;
}
