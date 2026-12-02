import { TestBed } from '@automock/jest';
import { In, Repository } from 'typeorm';
import { TaskPhaseRepository } from '../../../../src/resources/task-phase/task-phase.repository';
import { TaskPhase } from '../../../../src/resources/task-phase/entities/task-phase.entity';
import { ProjectPhasesRelation } from '../../../../src/resources/task-project/entities/project-phases-relation.entity';
import { finalizeAuditChanges, runWithAuditContext } from '../../../../src/common/audit-context.storage';

function fakeQueryBuilder (rows: unknown[]) {
    const qb: Record<string, jest.Mock> = {};
    for (const method of ['innerJoin', 'where', 'andWhere', 'select', 'distinct']) {
        qb[method] = jest.fn(() => qb);
    }
    qb.getRawMany = jest.fn(async () => rows);
    return qb;
}

function build (phaseRows: unknown[], phases: Partial<TaskPhase>[], relations: Partial<ProjectPhasesRelation>[] = []) {
    const qb = fakeQueryBuilder(phaseRows);
    const typeorm = {
        createQueryBuilder: jest.fn(() => qb),
        find: jest.fn(async () => phases),
        manager: { find: jest.fn(async () => relations) },
        delete: jest.fn(async () => ({ affected: 1 })),
    } as unknown as jest.Mocked<Repository<TaskPhase>>;
    return { repository: new TaskPhaseRepository(typeorm), typeorm, qb };
}

describe('TaskPhaseRepository', () => {
    it('should be defined', () => {
        const { unit } = TestBed.create(TaskPhaseRepository).compile();
        expect(unit).toBeDefined();
    });

    // A deleted phase must stay findable in each linked Project's Activity,
    // so it is recorded with those Projects' ids before the row goes.
    describe('deleteOneWithRelations', () => {
        it('records the phase and its Projects for the audit log, then deletes it', async () => {
            const { repository, typeorm } = build([], [], [{ projectId: 3 }, { projectId: 4 }] as Partial<ProjectPhasesRelation>[]);
            const phase = { id: 30, name: 'Review' } as TaskPhase;

            const changes = await runWithAuditContext(async () => {
                await repository.deleteOneWithRelations(30, phase);
                return finalizeAuditChanges();
            });

            expect(typeorm.delete).toHaveBeenCalledWith(30);
            expect(changes).toEqual([{
                entityName: 'TaskPhase',
                entityId: 30,
                action: 'delete',
                fields: [
                    { field: 'name', from: 'Review' },
                    { field: 'projectId', from: 3 },
                    { field: 'projectId', from: 4 },
                ],
            }]);
        });
    });

    describe('findForProjects', () => {
        it('returns nothing without accessible projects and does not query', async () => {
            const { repository, typeorm } = build([], []);
            await expect(repository.findForProjects([])).resolves.toEqual([]);
            expect(typeorm.createQueryBuilder).not.toHaveBeenCalled();
            expect(typeorm.find).not.toHaveBeenCalled();
        });

        it('loads phases linked to the projects, tasks ordered, and keeps only their tasks', async () => {
            const { repository, typeorm, qb } = build([{ id: 5 }, { id: '6' }], [
                { id: 5, tasks: [{ id: 1, projectId: 10 }, { id: 2, projectId: 99 }, { id: 3, projectId: null }] as never },
                { id: 6, tasks: [{ id: 4, projectId: 11 }] as never },
            ]);
            const result = await repository.findForProjects([10, 11]);
            expect(qb.innerJoin).toHaveBeenCalledWith('phase.projectPhasesRelations', 'relation');
            expect(qb.where).toHaveBeenCalledWith('relation.projectId IN (:...projectIds)', { projectIds: [10, 11] });
            expect(typeorm.find).toHaveBeenCalledWith({
                where: { id: In([5, 6]) },
                relations: ['tasks'],
                order: { tasks: { orderId: 'ASC' } },
            });
            expect(result.map((phase) => phase.tasks.map((task) => task.id))).toEqual([[1], [4]]);
        });

        it('no linked phases: no second query', async () => {
            const { repository, typeorm } = build([], []);
            await expect(repository.findForProjects([10])).resolves.toEqual([]);
            expect(typeorm.find).not.toHaveBeenCalled();
        });
    });

    describe('findOneForProjects', () => {
        it('loads one phase and keeps only tasks of the given projects', async () => {
            const { repository, typeorm } = build([], [
                { id: 5, tasks: [{ id: 1, projectId: 10 }, { id: 2, projectId: 99 }] as never },
            ]);
            const phase = await repository.findOneForProjects(5, [10]);
            expect(typeorm.find).toHaveBeenCalledWith({
                where: { id: 5 },
                relations: ['tasks'],
                order: { tasks: { orderId: 'ASC' } },
            });
            expect(phase.tasks.map((task) => task.id)).toEqual([1]);
        });

        it('returns null when the phase is missing', async () => {
            const { repository } = build([], []);
            await expect(repository.findOneForProjects(5, [10])).resolves.toBeNull();
        });
    });

    describe('relations', () => {
        it('findRelations returns the phase relation rows', async () => {
            const { repository, typeorm } = build([], [], [{ id: 50, projectId: 10 }, { id: 51, projectId: null }]);
            await expect(repository.findRelations(5)).resolves.toEqual([{ id: 50, projectId: 10 }, { id: 51, projectId: null }]);
            expect(typeorm.manager.find).toHaveBeenCalledWith(ProjectPhasesRelation, {
                select: { id: true, projectId: true },
                where: { phaseId: 5 },
                loadEagerRelations: false,
            });
        });

        it('findProjectIds returns distinct non-null project ids', async () => {
            const { repository } = build([], [], [
                { id: 50, projectId: 10 }, { id: 51, projectId: 10 }, { id: 52, projectId: null }, { id: 53, projectId: 11 },
            ]);
            await expect(repository.findProjectIds(5)).resolves.toEqual([10, 11]);
        });
    });
});
