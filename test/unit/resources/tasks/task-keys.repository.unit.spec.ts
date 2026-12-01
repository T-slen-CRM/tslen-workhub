import { EntityManager, Repository } from 'typeorm';
import { TasksRepository } from '../../../../src/resources/tasks/tasks.repository';
import { Tasks } from '../../../../src/resources/tasks/entities/task.entity';
import { TaskKeyAlias } from '../../../../src/resources/tasks/entities/task-key-alias.entity';
import { TaskProject } from '../../../../src/resources/task-project/entities/task-project.entity';

type Row = Record<string, unknown>;

/**
 * In-memory EntityManager for task numbering and key aliases: equality
 * `where` only, plus `save` (insert or update by id) and `increment`, the
 * calls the repository makes inside its transactions.
 */
class FakeEntityManager {
    private nextId = 1000;
    constructor (public readonly tables: Map<unknown, Row[]>) {}

    rows (entity: unknown): Row[] {
        if (!this.tables.has(entity)) {
            this.tables.set(entity, []);
        }
        return this.tables.get(entity);
    }

    private matches (row: Row, where: Row): boolean {
        return Object.entries(where).every(([key, value]) => row[key] === value);
    }

    async find (entity: unknown, options: { where: Row }): Promise<Row[]> {
        return this.rows(entity).filter((row) => this.matches(row, options.where)).map((row) => ({ ...row }));
    }

    public readonly findOneCalls: { entity: unknown; options: Row }[] = [];
    async findOne (entity: unknown, options: { where: Row }): Promise<Row | null> {
        this.findOneCalls.push({ entity, options });
        return (await this.find(entity, options))[0] ?? null;
    }

    async save (entity: unknown, data: Row): Promise<Row> {
        const rows = this.rows(entity);
        const existing = data.id !== undefined ? rows.find((row) => row.id === data.id) : undefined;
        if (existing) {
            Object.assign(existing, data);
            return { ...existing };
        }
        const row = { ...data, id: data.id ?? this.nextId++ };
        rows.push(row);
        return { ...row };
    }

    async increment (entity: unknown, where: Row, column: string, by: number): Promise<void> {
        for (const row of this.rows(entity)) {
            if (this.matches(row, where)) {
                row[column] = Number(row[column] ?? 0) + by;
            }
        }
    }

    async transaction<T> (work: (manager: FakeEntityManager) => Promise<T>): Promise<T> {
        return work(this);
    }
}

function setup (tables: [unknown, Row[]][]): { repository: TasksRepository; manager: FakeEntityManager } {
    const manager = new FakeEntityManager(new Map(tables));
    const repository = new TasksRepository({} as Repository<Tasks>, manager as unknown as EntityManager);
    return { repository, manager };
}

describe('TasksRepository task numbering and Task keys', () => {
    describe('createOneWithRelations', () => {
        it('gives each new task of a Project the next number', async () => {
            const { repository } = setup([[TaskProject, [{ id: 1, companyId: 1, key: 'WEB', lastTaskNumber: 41 }]]]);

            const first = await repository.createOneWithRelations({ title: 'A', projectId: 1 } as never);
            const second = await repository.createOneWithRelations({ title: 'B', projectId: 1 } as never);

            expect(first.number).toBe(42);
            expect(second.number).toBe(43);
        });

        it('never reuses a number after a delete', async () => {
            const { repository, manager } = setup([[TaskProject, [{ id: 1, companyId: 1, key: 'WEB', lastTaskNumber: 0 }]]]);
            const first = await repository.createOneWithRelations({ title: 'A', projectId: 1 } as never);
            manager.tables.set(Tasks, manager.rows(Tasks).filter((row) => row.id !== first.id));

            const next = await repository.createOneWithRelations({ title: 'B', projectId: 1 } as never);

            expect(first.number).toBe(1);
            expect(next.number).toBe(2);
        });

        it('ignores a number sent in the body', async () => {
            const { repository } = setup([[TaskProject, [{ id: 1, companyId: 1, key: 'WEB', lastTaskNumber: 5 }]]]);

            const task = await repository.createOneWithRelations({ title: 'A', projectId: 1, number: 1 } as never);

            expect(task.number).toBe(6);
        });

        it('leaves a projectless task without a number', async () => {
            const { repository } = setup([]);

            const task = await repository.createOneWithRelations({ title: 'A', projectId: null } as never);

            expect(task.number).toBeNull();
        });
    });

    describe('updateOneWithRelations', () => {
        const tables = (): [unknown, Row[]][] => [
            [TaskProject, [
                { id: 1, companyId: 1, key: 'APP', lastTaskNumber: 7 },
                { id: 2, companyId: 1, key: 'WEB', lastTaskNumber: 42 },
            ]],
            [Tasks, [{ id: 10, title: 'A', projectId: 1, number: 7 }]],
        ];

        it('keeps the number when the task stays in its Project', async () => {
            const { repository, manager } = setup(tables());

            const task = await repository.updateOneWithRelations({ id: 10, title: 'Renamed', projectId: 1, number: 7 } as never);

            expect(task.number).toBe(7);
            expect(manager.rows(TaskKeyAlias)).toEqual([]);
        });

        it('takes the next number of the new Project on a move and keeps the old key as an alias', async () => {
            const { repository, manager } = setup(tables());

            const task = await repository.updateOneWithRelations({ id: 10, title: 'A', projectId: 2, number: 7 } as never);

            expect(task).toMatchObject({ projectId: 2, number: 43 });
            expect(manager.rows(TaskKeyAlias)).toEqual([expect.objectContaining({ taskId: 10, projectId: 1, number: 7 })]);
        });

        it('locks the task row while reading its Project and number, so two concurrent moves can\'t both alias the old key', async () => {
            const { repository, manager } = setup(tables());

            await repository.updateOneWithRelations({ id: 10, title: 'A', projectId: 2, number: 7 } as never);

            const read = manager.findOneCalls.find((call) => call.entity === Tasks && (call.options.where as Row).id === 10);
            expect(read?.options.lock).toEqual({ mode: 'pessimistic_write' });
        });

        it('a moved task\'s old key still resolves to it', async () => {
            const { repository } = setup(tables());
            await repository.updateOneWithRelations({ id: 10, title: 'A', projectId: 2, number: 7 } as never);

            await expect(repository.findIdByKey(1, 'APP', 7)).resolves.toBe(10);
            await expect(repository.findIdByKey(1, 'WEB', 43)).resolves.toBe(10);
        });

        it('never reissues an old key: the source Project goes on counting after it', async () => {
            const { repository } = setup(tables());
            await repository.updateOneWithRelations({ id: 10, title: 'A', projectId: 2, number: 7 } as never);

            const next = await repository.createOneWithRelations({ title: 'B', projectId: 1 } as never);

            expect(next.number).toBe(8);
            await expect(repository.findIdByKey(1, 'APP', 7)).resolves.toBe(10);
        });

        it('a projectless task moved into a Project gets a number, with no alias', async () => {
            const { repository, manager } = setup([
                [TaskProject, [{ id: 2, companyId: 1, key: 'WEB', lastTaskNumber: 0 }]],
                [Tasks, [{ id: 11, title: 'A', projectId: null, number: null }]],
            ]);

            const task = await repository.updateOneWithRelations({ id: 11, title: 'A', projectId: 2 } as never);

            expect(task.number).toBe(1);
            expect(manager.rows(TaskKeyAlias)).toEqual([]);
        });
    });

    describe('findIdByKey', () => {
        const tables = (): [unknown, Row[]][] => [
            [TaskProject, [
                { id: 1, companyId: 1, key: 'WEB', lastTaskNumber: 2 },
                { id: 2, companyId: 2, key: 'WEB', lastTaskNumber: 2 },
            ]],
            [Tasks, [
                { id: 10, projectId: 1, number: 2 },
                { id: 20, projectId: 2, number: 2 },
            ]],
        ];

        it('finds the task of the Caller\'s Company only', async () => {
            const { repository } = setup(tables());

            await expect(repository.findIdByKey(1, 'WEB', 2)).resolves.toBe(10);
            await expect(repository.findIdByKey(2, 'WEB', 2)).resolves.toBe(20);
        });

        it('an old Task key of a Project whose generated key was corrected still leads to the task', async () => {
            const { repository } = setup([
                [TaskProject, [{ id: 1, companyId: 1, key: 'APP', previousKey: 'PRJ', lastTaskNumber: 12 }]],
                [Tasks, [{ id: 10, projectId: 1, number: 12 }]],
            ]);

            await expect(repository.findIdByKey(1, 'PRJ', 12)).resolves.toBe(10);
            await expect(repository.findIdByKey(1, 'APP', 12)).resolves.toBe(10);
            await expect(repository.findIdByKey(2, 'PRJ', 12)).resolves.toBeNull();
        });

        it('is null for an unknown key, number or Company', async () => {
            const { repository } = setup(tables());

            await expect(repository.findIdByKey(1, 'APP', 2)).resolves.toBeNull();
            await expect(repository.findIdByKey(1, 'WEB', 3)).resolves.toBeNull();
            await expect(repository.findIdByKey(3, 'WEB', 2)).resolves.toBeNull();
        });
    });
});
