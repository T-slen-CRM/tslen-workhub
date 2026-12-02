import { TestBed } from '@automock/jest';
import { EntityManager, FindOperator, In, Repository } from 'typeorm';
import { Role } from '@tslen-workhub/shared';
import { Caller } from '../../../../src/common/access/access.types';
import { TaskUserAssignmentRelation } from '../../../../src/resources/tasks/entities/taskUserAssignment.entity';
import { TasksRepository } from '../../../../src/resources/tasks/tasks.repository';
import { mockedTask } from '../../../shared/task';
import { Tasks } from '../../../../src/resources/tasks/entities/task.entity';
import { TaskAttachments } from '../../../../src/resources/tasks/entities/task-attachments.entity';
import { Users } from '../../../../src/resources/users/entities/users.entity';
import { TaskPhase } from '../../../../src/resources/task-phase/entities/task-phase.entity';
import { finalizeAuditChanges, runWithAuditContext } from '../../../../src/common/audit-context.storage';

type Row = Record<string, unknown>;

/**
 * Minimal in-memory EntityManager: applies the same `where` shapes the
 * repository sends (equality, In, IsNull, OR-arrays) to fixed rows per entity.
 */
class FakeEntityManager {
    public readonly calls: { entity: unknown; options: unknown }[] = [];
    constructor (private readonly tables: Map<unknown, Row[]>) {}

    private matches (row: Row, where: Row): boolean {
        return Object.entries(where).every(([key, condition]) => {
            const value = row[key];
            if (condition instanceof FindOperator) {
                if (condition.type === 'in') {
                    return (condition.value as unknown[]).includes(value);
                }
                if (condition.type === 'isNull') {
                    return value === null || value === undefined;
                }
                throw new Error(`Unsupported FindOperator in test fake: ${condition.type}`);
            }
            return value === condition;
        });
    }

    async find (entity: unknown, options: { where: Row | Row[] }): Promise<Row[]> {
        this.calls.push({ entity, options });
        const clauses = Array.isArray(options.where) ? options.where : [options.where];
        return (this.tables.get(entity) ?? []).filter((row) => clauses.some((where) => this.matches(row, where)));
    }

    async findOne (entity: unknown, options: { where: Row }): Promise<Row | null> {
        return (await this.find(entity, options))[0] ?? null;
    }

    public readonly updates: { entity: unknown; where: Row; columns: Row }[] = [];
    async update (entity: unknown, where: Row, columns: Row): Promise<void> {
        this.updates.push({ entity, where, columns });
        for (const row of this.tables.get(entity) ?? []) {
            if (this.matches(row, where)) {
                Object.assign(row, columns);
            }
        }
    }

    public readonly deletes: { entity: unknown; id: unknown }[] = [];
    async delete (entity: unknown, id: unknown): Promise<{ affected: number }> {
        this.deletes.push({ entity, id });
        return { affected: 1 };
    }

    async transaction<T> (work: (manager: FakeEntityManager) => Promise<T>): Promise<T> {
        return work(this);
    }
}

const caller: Caller = { id: 12, role: Role.User, companyId: 1, email: 'u@example.com' };

function fakeRepository (tables: Map<unknown, Row[]>): { repository: TasksRepository; manager: FakeEntityManager } {
    const manager = new FakeEntityManager(tables);
    const repository = new TasksRepository({} as Repository<Tasks>, manager as unknown as EntityManager);
    return { repository, manager };
}

describe('TaskRepository', () => {
    let repository: TasksRepository;
    let entityManager: EntityManager;
    beforeEach(async () => {
        const { unit, unitRef } = TestBed.create(TasksRepository).compile();
        repository = unit;
        entityManager = unitRef.get(EntityManager);
    });
    it('should be defined', () => {
        expect(repository).toBeDefined();
    });
    describe('multiReordering', () => {
        it('updates only the given columns per task and answers the reloaded tasks in input order', async () => {
            const tasks = [
                { id: 1, title: 'A', orderId: 0, phaseId: 1 },
                { id: 2, title: 'B', orderId: 1, phaseId: 1 },
            ];
            const { repository: repo, manager } = fakeRepository(new Map([[Tasks, tasks]]));

            const result = await repo.multiReordering([{ id: 2, orderId: 0, phaseId: 3 }, { id: 1, orderId: 1 }]);

            expect(manager.updates).toEqual([
                { entity: Tasks, where: { id: 2 }, columns: { orderId: 0, phaseId: 3 } },
                { entity: Tasks, where: { id: 1 }, columns: { orderId: 1 } },
            ]);
            expect(result.map((task) => task.id)).toEqual([2, 1]);
            expect(result[0]).toMatchObject({ title: 'B', orderId: 0, phaseId: 3 });
        });

        // manager.update reaches the audit subscriber without the task's id, so a
        // card dragged to another phase never showed up in Project Activity or
        // the task's history. Order-only changes stay out: they are noise.
        it('records each task that changed phase, with its id and phase names, for the audit log', async () => {
            const tasks = [
                { id: 1, title: 'A', orderId: 0, phaseId: 1 },
                { id: 2, title: 'B', orderId: 1, phaseId: 1 },
            ];
            const phases = [{ id: 1, name: 'Todo' }, { id: 3, name: 'Done' }];
            const { repository: repo } = fakeRepository(new Map<unknown, Row[]>([[Tasks, tasks], [TaskPhase, phases]]));

            const changes = await runWithAuditContext(async () => {
                await repo.multiReordering([{ id: 2, orderId: 0, phaseId: 3 }, { id: 1, orderId: 1, phaseId: 1 }]);
                return finalizeAuditChanges();
            });

            expect(changes).toEqual([{
                entityName: 'Tasks',
                entityId: 2,
                action: 'update',
                fields: [{ field: 'phaseId', from: 1, fromLabel: 'Todo', to: 3, toLabel: 'Done' }],
            }]);
        });

        it('returns [] for an empty batch', async () => {
            const { repository: repo } = fakeRepository(new Map());

            await expect(repo.multiReordering([])).resolves.toEqual([]);
        });
    });

    // repository.delete(id) reaches the audit subscriber without the row, so a
    // deleted task left no trace in Project Activity or the audit log.
    describe('deleteOneWithRelations', () => {
        it('deletes the task by id and records what was deleted for the audit log', async () => {
            const { repository: repo, manager } = fakeRepository(new Map());
            const task = { id: 7, title: 'Old', projectId: 3, phaseId: 30, number: 12 } as unknown as Tasks;

            const changes = await runWithAuditContext(async () => {
                await repo.deleteOneWithRelations(7, task);
                return finalizeAuditChanges();
            });

            expect(manager.deletes).toEqual([{ entity: Tasks, id: 7 }]);
            expect(changes).toEqual([{
                entityName: 'Tasks',
                entityId: 7,
                action: 'delete',
                fields: [
                    { field: 'title', from: 'Old' },
                    { field: 'projectId', from: 3 },
                    { field: 'phaseId', from: 30 },
                    { field: 'number', from: 12 },
                ],
            }]);
        });
    });

    describe('loadWriteFacts', () => {
        it('maps active referenced users to their company and keeps only the caller\'s unattached uploads', async () => {
            const { repository: repo } = fakeRepository(new Map<unknown, Row[]>([
                [Users, [
                    { id: 2, companyId: 1, isActive: 1, lastDayInCompany: null },
                    { id: 3, companyId: 2, isActive: 1, lastDayInCompany: null },
                    { id: 4, companyId: 1, isActive: 0, lastDayInCompany: null },
                    { id: 5, companyId: 1, isActive: 1, lastDayInCompany: '2000-01-01' },
                    { id: 6, companyId: 1, isActive: 1, lastDayInCompany: null },
                ]],
                [TaskAttachments, [
                    { id: 50, taskId: null, uploadedBy: 12 },
                    { id: 51, taskId: 9, uploadedBy: 12 },
                    { id: 52, taskId: null, uploadedBy: 13 },
                    { id: 53, taskId: null, uploadedBy: 12 },
                ]],
            ]));

            const facts = await repo.loadWriteFacts(12, [2, 3, 4, 5], [50, 51, 52]);

            expect([...facts.activeUserCompanyIds]).toEqual([[2, 1], [3, 2]]);
            expect([...facts.claimableAttachmentIds]).toEqual([50]);
        });

        it('queries nothing for empty references', async () => {
            const { repository: repo, manager } = fakeRepository(new Map());

            const facts = await repo.loadWriteFacts(12, [], []);

            expect(manager.calls).toEqual([]);
            expect(facts.activeUserCompanyIds.size).toBe(0);
            expect(facts.claimableAttachmentIds.size).toBe(0);
        });
    });

    describe('deleteAttachment', () => {
        it('deletes the TaskAttachments row by id', async () => {
            const deleteSpy = jest.spyOn(entityManager, 'delete').mockResolvedValue(undefined);

            await repository.deleteAttachment(2);

            expect(deleteSpy).toHaveBeenCalledWith(TaskAttachments, 2);
        });
    });

    describe('saveAttachments', () => {
        it('persists the given attachments and returns the saved rows (with real ids)', async () => {
            const toSave = [{ url: '/x', originName: 'a.png' }] as TaskAttachments[];
            const saved = [{ id: 9, url: '/x', originName: 'a.png' }] as TaskAttachments[];
            const saveSpy = jest.spyOn(entityManager, 'save').mockResolvedValue(saved as never);

            const result = await repository.saveAttachments(toSave);

            expect(saveSpy).toHaveBeenCalledWith(TaskAttachments, toSave);
            expect(result).toBe(saved);
        });
    });

    describe('findAllFiltered', () => {
        it('applies phaseId and status plus the allowed project ids', async () => {
            const tasks = [mockedTask] as unknown as Tasks[];
            const findSpy = jest.spyOn(repository['tasksRepository'], 'find').mockResolvedValue(tasks);

            const result = await repository.findAllFiltered({ phaseId: 5, status: 'inProgress' }, [3, 4]);

            expect(findSpy).toHaveBeenCalledWith({ where: { projectId: In([3, 4]), phaseId: 5, status: 'inProgress' } });
            expect(result).toBe(tasks);
        });

        it('uses the explicit projectId when it is among the allowed ids', async () => {
            const findSpy = jest.spyOn(repository['tasksRepository'], 'find').mockResolvedValue([]);

            await repository.findAllFiltered({ projectId: 3 }, [3, 4]);

            expect(findSpy).toHaveBeenCalledWith({ where: { projectId: 3 } });
        });

        it('returns [] without querying when the explicit projectId is not allowed', async () => {
            const findSpy = jest.spyOn(repository['tasksRepository'], 'find');

            const result = await repository.findAllFiltered({ projectId: 9 }, [3, 4]);

            expect(result).toEqual([]);
            expect(findSpy).not.toHaveBeenCalled();
        });
    });

    describe('findAllForCaller', () => {
        const tasks: Row[] = [
            { id: 1, projectId: 3, createdBy: '99' },
            { id: 2, projectId: 4, createdBy: '12' },
            { id: 3, projectId: null, createdBy: '12' },
            { id: 4, projectId: null, createdBy: '99' },
            { id: 5, projectId: null, createdBy: '98' },
            { id: 6, projectId: 4, createdBy: '99' },
        ];
        const assignments: Row[] = [
            { id: 1, taskId: 4, userId: 12 },
            { id: 2, taskId: 6, userId: 12 },
            { id: 3, taskId: 5, userId: 77 },
        ];
        const tables = () => new Map<unknown, Row[]>([[Tasks, tasks], [TaskUserAssignmentRelation, assignments]]);

        it('returns tasks of the given projects plus the caller\'s own projectless tasks', async () => {
            const { repository } = fakeRepository(tables());

            const result = await repository.findAllForCaller(caller, [3]);

            expect(result.map((t) => t.id).sort()).toEqual([1, 3, 4]);
        });

        it('returns only the caller\'s projectless tasks when no project is accessible', async () => {
            const { repository } = fakeRepository(tables());

            const result = await repository.findAllForCaller(caller, []);

            expect(result.map((t) => t.id).sort()).toEqual([3, 4]);
        });

        it('returns every task, including other users\' projectless tasks, for a superadmin', async () => {
            const { repository, manager } = fakeRepository(tables());
            const superadmin: Caller = { id: 50, role: Role.Superadmin, companyId: null, email: 's@example.com' };

            const result = await repository.findAllForCaller(superadmin, [3]);

            expect(result.map((t) => t.id).sort()).toEqual([1, 2, 3, 4, 5, 6]);
            expect(manager.calls.some((call) => call.entity === TaskUserAssignmentRelation)).toBe(false);
        });

        it('keeps the caller-scoped query for a company admin', async () => {
            const { repository } = fakeRepository(tables());
            const admin: Caller = { ...caller, role: Role.Admin };

            const result = await repository.findAllForCaller(admin, [3]);

            expect(result.map((t) => t.id).sort()).toEqual([1, 3, 4]);
        });

        it('never filters the eager assignee relation of the loaded tasks (no relation in the task where)', async () => {
            const { repository, manager } = fakeRepository(tables());

            await repository.findAllForCaller(caller, [3]);

            const taskCall = manager.calls.find((call) => call.entity === Tasks);
            const where = (taskCall.options as { where: Row[] }).where;
            for (const clause of where) {
                expect(Object.keys(clause)).not.toContain('taskUserAssignmentRelations');
            }
        });
    });

    describe('findAccessRow', () => {
        it('returns the task\'s project, creator and assignee ids', async () => {
            const { repository } = fakeRepository(new Map<unknown, Row[]>([
                [Tasks, [{ id: 5, projectId: null, createdBy: '12' }]],
                [TaskUserAssignmentRelation, [
                    { id: 1, taskId: 5, userId: 13 },
                    { id: 2, taskId: 6, userId: 14 },
                    { id: 3, taskId: 5, userId: null },
                ]],
            ]));

            await expect(repository.findAccessRow(5)).resolves.toEqual({ projectId: null, createdBy: '12', assigneeIds: [13] });
        });

        it('returns null for an unknown task', async () => {
            const { repository } = fakeRepository(new Map());
            await expect(repository.findAccessRow(5)).resolves.toBeNull();
        });
    });

    describe('findAttachmentAccessRow', () => {
        it('returns the attachment\'s taskId and uploader', async () => {
            const { repository } = fakeRepository(new Map<unknown, Row[]>([
                [TaskAttachments, [{ id: 4, taskId: null, uploadedBy: 12 }]],
            ]));

            await expect(repository.findAttachmentAccessRow(4)).resolves.toEqual({ taskId: null, uploadedBy: 12 });
        });

        it('returns null for an unknown attachment', async () => {
            const { repository } = fakeRepository(new Map());
            await expect(repository.findAttachmentAccessRow(4)).resolves.toBeNull();
        });
    });
});
