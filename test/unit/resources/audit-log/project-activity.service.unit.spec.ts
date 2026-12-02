import { TestBed } from '@automock/jest';
import { AuditLogService } from '../../../../src/resources/audit-log/audit-log.service';
import { AuditLogRepository, ProjectActivityScope } from '../../../../src/resources/audit-log/audit-log.repository';
import { AuditLog } from '../../../../src/resources/audit-log/entities/audit-log.entity';
import { UsersRepository } from '../../../../src/resources/users/users.repository';
import { Users } from '../../../../src/resources/users/entities/users.entity';

describe('AuditLogService.findProjectActivity', () => {
    const scope: ProjectActivityScope = {
        taskIds: [7, 8],
        commentTaskIds: new Map([[50, 7]]),
        phaseIds: [30],
    };

    function setup (rows: Partial<AuditLog>[]) {
        const { unit, unitRef } = TestBed.create(AuditLogService).compile();
        const repository = unitRef.get(AuditLogRepository);
        const usersRepository = unitRef.get(UsersRepository);
        repository.findProjectScope.mockResolvedValue(scope);
        repository.findDeletedTaskIds.mockResolvedValue([]);
        repository.findProjectActivityRows.mockResolvedValue(rows as AuditLog[]);
        repository.findApiTokenNames.mockResolvedValue(new Map([[42, 'Claude Code']]));
        usersRepository.findOne.mockResolvedValue({ id: 9, firstName: 'Ada', lastName: 'Lovelace' } as Users);
        return { unit, repository };
    }

    const at = new Date('2026-11-30T10:00:00.000Z');

    it('returns the Project\'s task, comment and phase changes, each tied to its task', async () => {
        const { unit } = setup([{
            id: 1, userId: 9, apiTokenId: null, createdAt: at,
            changes: [
                { entityName: 'Tasks', entityId: 7, action: 'update', fields: [{ field: 'title', from: 'A', to: 'B' }] },
                { entityName: 'TaskComment', entityId: 50, action: 'update', fields: [{ field: 'content', from: 'x', to: 'y' }] },
                { entityName: 'TaskPhase', entityId: 30, action: 'update', fields: [{ field: 'name', from: 'Todo', to: 'To do' }] },
            ],
        }]);

        const result = await unit.findProjectActivity(3, {});

        expect(result.map((e) => [e.entityName, e.entityId, e.taskId])).toEqual([
            ['Tasks', 7, 7],
            ['TaskComment', 50, 7],
            ['TaskPhase', 30, null],
        ]);
        expect(result[0]).toMatchObject({ createdAt: at, action: 'update', user: { id: 9, firstName: 'Ada', lastName: 'Lovelace' }, agent: null });
    });

    it('drops changes in the same request that belong to another Project or are side effects', async () => {
        const { unit } = setup([{
            id: 2, userId: 9, createdAt: at,
            changes: [
                { entityName: 'Tasks', entityId: 7, action: 'update', fields: [{ field: 'title', to: 'B' }] },
                { entityName: 'Tasks', entityId: 99, action: 'update', fields: [{ field: 'title', to: 'Other project' }] },
                { entityName: 'Notification', entityId: 1, action: 'insert', fields: [{ field: 'read', to: false }] },
            ],
        }]);

        const result = await unit.findProjectActivity(3, {});

        expect(result.map((e) => e.entityId)).toEqual([7]);
    });

    // findProjectScope only knows the tasks that still exist, so without the
    // deleted ones a deleted task's earlier changes vanished from Activity.
    it('keeps the earlier changes of a task deleted from the Project', async () => {
        const { unit, repository } = setup([{
            id: 4, userId: 9, createdAt: at,
            changes: [{ entityName: 'Tasks', entityId: 77, action: 'update', fields: [{ field: 'title', from: 'A', to: 'Gone' }] }],
        }]);
        repository.findDeletedTaskIds.mockResolvedValue([77]);

        const result = await unit.findProjectActivity(3, {});

        expect(repository.findDeletedTaskIds).toHaveBeenCalledWith(3, expect.any(Date));
        expect(repository.findProjectActivityRows.mock.calls[0][1].taskIds).toEqual([7, 8, 77]);
        expect(result.map((e) => [e.entityId, e.taskId])).toEqual([[77, 77]]);
    });

    it('keeps a deleted phase by its projectId field', async () => {
        const { unit } = setup([{
            id: 5, userId: 9, createdAt: at,
            changes: [{ entityName: 'TaskPhase', entityId: 31, action: 'delete', fields: [{ field: 'name', from: 'Review' }, { field: 'projectId', from: 3 }] }],
        }]);

        const result = await unit.findProjectActivity(3, {});

        expect(result.map((e) => [e.entityName, e.entityId])).toEqual([['TaskPhase', 31]]);
    });

    // The UI offers up to 30 days, but `since` comes from the client; an old
    // date would make one request scan the whole (never purged) audit log.
    it('never reads further back than 30 days, whatever since the client sends', async () => {
        const { unit, repository } = setup([]);
        const before = Date.now();

        await unit.findProjectActivity(3, { since: new Date('1970-01-01T00:00:00.000Z') });

        const since = repository.findProjectActivityRows.mock.calls[0][2] as Date;
        expect(since.getTime()).toBeGreaterThanOrEqual(before - 30 * 86_400_000);
        expect(repository.findDeletedTaskIds.mock.calls[0][1]).toEqual(since);
    });

    it('keeps a since within the last 30 days as it is', async () => {
        const { unit, repository } = setup([]);
        const since = new Date(Date.now() - 86_400_000);

        await unit.findProjectActivity(3, { since });

        expect(repository.findProjectActivityRows.mock.calls[0][2]).toEqual(since);
    });

    it('keeps a deleted or moved-out task by its projectId field', async () => {
        const { unit } = setup([{
            id: 3, userId: 9, createdAt: at,
            changes: [
                { entityName: 'Tasks', entityId: 77, action: 'delete', fields: [{ field: 'projectId', from: 3 }, { field: 'title', from: 'Gone' }] },
                { entityName: 'Tasks', entityId: 78, action: 'update', fields: [{ field: 'projectId', from: 3, to: 4 }] },
            ],
        }]);

        const result = await unit.findProjectActivity(3, {});

        expect(result.map((e) => e.entityId)).toEqual([77, 78]);
    });

    it('keeps a phase being linked to or unlinked from this Project', async () => {
        const { unit } = setup([{
            id: 4, userId: 9, createdAt: at,
            changes: [
                { entityName: 'ProjectPhasesRelation', entityId: 5, action: 'insert', fields: [{ field: 'projectId', to: 3 }, { field: 'phaseId', to: 31 }] },
                { entityName: 'ProjectPhasesRelation', entityId: 6, action: 'insert', fields: [{ field: 'projectId', to: 4 }] },
            ],
        }]);

        const result = await unit.findProjectActivity(3, {});

        expect(result.map((e) => e.entityId)).toEqual([5]);
    });

    it('labels an Agent change with the token name next to the owner', async () => {
        const { unit } = setup([{
            id: 5, userId: 9, apiTokenId: 42, createdAt: at,
            changes: [{ entityName: 'Tasks', entityId: 8, action: 'update', fields: [{ field: 'status', to: 'done' }] }],
        }]);

        const [entry] = await unit.findProjectActivity(3, {});

        expect(entry.user).toEqual({ id: 9, firstName: 'Ada', lastName: 'Lovelace' });
        expect(entry.agent).toEqual({ id: 42, name: 'Claude Code' });
    });

    it('filters by task: that task\'s own changes and its comments only', async () => {
        const { unit } = setup([{
            id: 6, userId: 9, createdAt: at,
            changes: [
                { entityName: 'Tasks', entityId: 7, action: 'update', fields: [{ field: 'title', to: 'B' }] },
                { entityName: 'Tasks', entityId: 8, action: 'update', fields: [{ field: 'title', to: 'C' }] },
                { entityName: 'TaskComment', entityId: 51, action: 'insert', fields: [{ field: 'taskId', to: 7 }, { field: 'content', to: 'hi' }] },
                { entityName: 'TaskPhase', entityId: 30, action: 'update', fields: [{ field: 'name', to: 'Doing' }] },
            ],
        }]);

        const result = await unit.findProjectActivity(3, { taskId: 7 });

        expect(result.map((e) => [e.entityName, e.entityId])).toEqual([['Tasks', 7], ['TaskComment', 51]]);
    });

    // The task filter has to narrow the query itself: filtering after the
    // row limit would lose an older task's changes in a busy Project.
    it('narrows the query to one task and its comments before the row limit', async () => {
        const { unit, repository } = setup([]);

        await unit.findProjectActivity(3, { taskId: 7 });

        const [, narrowed, , , options] = repository.findProjectActivityRows.mock.calls[0];
        expect(narrowed).toEqual({ taskIds: [7], commentTaskIds: new Map([[50, 7]]), phaseIds: [] });
        expect(options).toEqual({ taskOnly: true });
    });

    it('returns nothing for a task of another Project, without querying it', async () => {
        const { unit, repository } = setup([]);

        await expect(unit.findProjectActivity(3, { taskId: 999 })).resolves.toEqual([]);
        expect(repository.findProjectActivityRows).not.toHaveBeenCalled();
    });

    it('passes the since date to the query, defaulting to the last 30 days', async () => {
        const { unit, repository } = setup([]);
        const since = new Date(Date.now() - 2 * 86_400_000);

        await unit.findProjectActivity(3, { since });
        await unit.findProjectActivity(3, {});

        expect(repository.findProjectActivityRows.mock.calls[0]).toEqual([3, scope, since, 200, { taskOnly: false }]);
        const defaultSince = repository.findProjectActivityRows.mock.calls[1][2] as Date;
        expect(Date.now() - defaultSince.getTime()).toBeGreaterThanOrEqual(30 * 86_400_000 - 1000);
        expect(Date.now() - defaultSince.getTime()).toBeLessThanOrEqual(30 * 86_400_000 + 1000);
    });

    it('never returns request bodies, IPs or fields the audit log treats as secret', async () => {
        const { unit } = setup([{
            id: 7, userId: 9, createdAt: at, ip: '1.2.3.4', userAgent: 'curl', requestBody: { title: 'x' },
            changes: [{ entityName: 'Tasks', entityId: 7, action: 'update', fields: [{ field: 'title', to: 'B' }, { field: 'resetToken', to: 'abc' }] }],
        }]);

        const [entry] = await unit.findProjectActivity(3, {});

        expect(JSON.stringify(entry)).not.toMatch(/1\.2\.3\.4|curl|requestBody|resetToken|abc/);
        expect(entry.fields).toEqual([{ field: 'title', to: 'B' }]);
    });
});
