import { Injectable, NotFoundException } from '@nestjs/common';
import { BaseAbstractService } from '../../common/services/base/base.abstract.service';
import { Caller } from '../../common/access/access.types';
import { effectiveCaller } from '../../common/access/tenant.util';
import { effectiveProjectLevel } from '../task-project/project-access';
import { TaskProjectRepository } from '../task-project/task-project.repository';
import { TaskPhase } from './entities/task-phase.entity';
import { TaskPhaseRepository } from './task-phase.repository';
import { PhaseProjectFacts, referencedProjectIds, sanitizeTaskPhaseWrite, TaskPhaseWriteContext } from './task-phase-write.sanitizer';
import { CreateTaskPhaseDto } from './dto/create-task-phase.dto';
import { UpdateTaskPhaseDto } from './dto/update-task-phase.dto';

@Injectable()
export class TaskPhaseService extends BaseAbstractService<TaskPhase> {
    constructor (
    protected readonly repository: TaskPhaseRepository,
    private readonly taskProjectRepository: TaskProjectRepository,
    ) {
        super(repository, null);
        this.currentRepository = repository;
    }

    /** Phases of the caller's accessible projects, each with only those projects' tasks. */
    async findAll (caller: Caller): Promise<TaskPhase[]> {
        const projectIds = await this.taskProjectRepository.findAccessibleProjectIds(caller);
        return this.repository.findForProjects(projectIds);
    }

    /** Only the allowlisted body is saved (see sanitizeTaskPhaseWrite). */
    async create (data: CreateTaskPhaseDto, caller: Caller): Promise<TaskPhase> {
        const ctx = await this.loadWriteContext(null, data, caller);
        const clean = sanitizeTaskPhaseWrite(data, 'create', ctx);
        return this.repository.create(clean as unknown as TaskPhase);
    }

    /**
     * Only allowlisted fields are written onto this phase, and the answer
     * is the reloaded phase with tasks of the caller's accessible projects.
     */
    async updatePhase (id: number, data: UpdateTaskPhaseDto, caller: Caller): Promise<TaskPhase> {
        const ctx = await this.loadWriteContext(id, data, caller);
        if (ctx.companyId === null) {
            throw new NotFoundException();
        }
        const clean = sanitizeTaskPhaseWrite(data, 'update', ctx);
        const saved = await this.repository.save({ id, ...clean } as unknown as TaskPhase);
        const projectIds = await this.taskProjectRepository.findAccessibleProjectIds(caller);
        return (await this.repository.findOneForProjects(id, projectIds)) ?? saved;
    }

    /**
     * DB facts for the sanitizer: the phase's own relation rows and
     * company, and the caller's effective level on every project the body
     * or the phase references (superadmin as each project company's admin).
     */
    private async loadWriteContext (phaseId: number | null, body: unknown, caller: Caller): Promise<TaskPhaseWriteContext> {
        const relations = phaseId !== null ? await this.repository.findRelations(phaseId) : [];
        const ownProjectIds = relations.map((row) => row.projectId).filter((id): id is number => id !== null);
        const projectIds = [...new Set([...ownProjectIds, ...referencedProjectIds(body)])];
        const projects = new Map<number, PhaseProjectFacts>();
        for (const projectId of projectIds) {
            const info = await this.taskProjectRepository.findAccessInfo(projectId, caller.id);
            if (!info) {
                continue;
            }
            const asCaller = effectiveCaller(caller, info);
            projects.set(projectId, {
                companyId: info.companyId,
                level: asCaller ? effectiveProjectLevel(asCaller, info) : null,
            });
        }
        const phaseCompany = ownProjectIds.length > 0 ? projects.get(ownProjectIds[0])?.companyId ?? null : null;
        return {
            phaseId,
            companyId: phaseCompany,
            ownRelationIds: new Set(relations.map((row) => row.id)),
            projects,
        };
    }
}
