import { BaseAbstractRepository } from '../../common/repositories/base/base.abstract.repository';
import { InjectRepository } from '@nestjs/typeorm';
import { DeleteResult, In, Repository } from 'typeorm';
import { pushAuditChange } from '../../common/audit-context.storage';
import { TaskPhase } from './entities/task-phase.entity';
import { ProjectPhasesRelation } from '../task-project/entities/project-phases-relation.entity';

export class TaskPhaseRepository extends BaseAbstractRepository<TaskPhase>{
    constructor (
    @InjectRepository(TaskPhase)
    private readonly taskPhaseRepository: Repository<TaskPhase>
    ) {
        super(taskPhaseRepository);
    }

    /**
     * Used by BaseAbstractService.delete. repository.delete(id) reaches the
     * audit subscriber without the row, and a phase can be linked to several
     * Projects, so the deletion is recorded here with every linked Project's
     * id (read before the row and its links go).
     */
    async deleteOneWithRelations (id: number, entity: TaskPhase): Promise<DeleteResult> {
        const relations = await this.taskPhaseRepository.manager.find(ProjectPhasesRelation, {
            select: { projectId: true },
            where: { phaseId: id },
            loadEagerRelations: false,
        });
        const result = await this.taskPhaseRepository.delete(id);
        pushAuditChange({
            entityName: 'TaskPhase',
            entityId: id,
            action: 'delete',
            fields: [
                { field: 'name', from: entity.name ?? null },
                ...relations
                    .filter((relation) => relation.projectId !== null && relation.projectId !== undefined)
                    .map((relation) => ({ field: 'projectId', from: relation.projectId })),
            ],
        });
        return result;
    }

    /**
     * Phases linked to any of the projects, with their eager tasks ordered
     * by orderId. A phase can be linked to several projects, so each
     * phase's tasks are cut down to the given projects' tasks.
     */
    async findForProjects (projectIds: number[]): Promise<TaskPhase[]> {
        if (projectIds.length === 0) {
            return [];
        }
        const rows: { id: number | string }[] = await this.taskPhaseRepository.createQueryBuilder('phase')
            .innerJoin('phase.projectPhasesRelations', 'relation')
            .where('relation.projectId IN (:...projectIds)', { projectIds })
            .select('phase.id', 'id')
            .distinct(true)
            .getRawMany();
        if (rows.length === 0) {
            return [];
        }
        const phases = await this.taskPhaseRepository.find({
            where: { id: In(rows.map((row) => Number(row.id))) },
            relations: ['tasks'],
            order: { tasks: { orderId: 'ASC' } },
        });
        return phases.map((phase) => keepTasksOf(phase, projectIds));
    }

    /** One phase with its tasks cut down to the given projects' tasks; null when missing. */
    async findOneForProjects (id: number, projectIds: number[]): Promise<TaskPhase | null> {
        const [phase] = await this.taskPhaseRepository.find({
            where: { id },
            relations: ['tasks'],
            order: { tasks: { orderId: 'ASC' } },
        });
        return phase ? keepTasksOf(phase, projectIds) : null;
    }

    /** The phase's projectPhasesRelation rows. */
    async findRelations (phaseId: number): Promise<{ id: number; projectId: number | null }[]> {
        const rows = await this.taskPhaseRepository.manager.find(ProjectPhasesRelation, {
            select: { id: true, projectId: true },
            where: { phaseId },
            loadEagerRelations: false,
        });
        return rows.map((row) => ({
            id: Number(row.id),
            projectId: row.projectId === null || row.projectId === undefined ? null : Number(row.projectId),
        }));
    }

    /** Distinct projects the phase is linked to via projectPhasesRelation. */
    async findProjectIds (phaseId: number): Promise<number[]> {
        const rows = await this.findRelations(phaseId);
        return [...new Set(rows.map((row) => row.projectId).filter((id): id is number => id !== null))];
    }
}

function keepTasksOf (phase: TaskPhase, projectIds: number[]): TaskPhase {
    const allowed = new Set(projectIds);
    phase.tasks = (phase.tasks ?? []).filter((task) => task.projectId !== null && allowed.has(Number(task.projectId)));
    return phase;
}
