import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
    referencedUserIds,
    sanitizeTaskProjectWrite,
    TaskProjectWriteContext,
} from '../../../../src/resources/task-project/task-project-write.sanitizer';

const PROJECT = 1;

/** Project 1 of company 4: users 7, 8 are company users; permission rows 10, 11; relations 20→30, 21→31. */
function updateCtx (overrides: Partial<TaskProjectWriteContext> = {}): TaskProjectWriteContext {
    return {
        projectId: PROJECT,
        companyUserIds: new Set([7, 8]),
        ownPermissionIds: new Set([10, 11]),
        ownRelationPhaseIds: new Map([[20, 30], [21, 31]]),
        linkedPhaseIds: new Set([30, 31]),
        callerLevel: 'admin',
        storedProject: { name: 'Stored', logo: null, description: 'Desc', slackChannel: null, isPrivate: 0 },
        storedPermissions: new Map([[10, { userId: 7, permission: 'admin' }], [11, { userId: 8, permission: null }]]),
        storedPhases: new Map([[30, { name: 'ToDo', isMuted: false }], [31, { name: 'Done', isMuted: true }]]),
        ...overrides,
    };
}

function createCtx (overrides: Partial<TaskProjectWriteContext> = {}): TaskProjectWriteContext {
    return {
        projectId: null,
        companyUserIds: new Set([7, 8]),
        ownPermissionIds: new Set(),
        ownRelationPhaseIds: new Map(),
        linkedPhaseIds: new Set(),
        ...overrides,
    };
}

describe('sanitizeTaskProjectWrite', () => {
    describe('top-level allowlist', () => {
        const body = {
            name: 'n', logo: 'l', description: 'd', slackChannel: 's', isPrivate: 1,
            id: 99, companyId: 99, createdAt: '2026-01-01', deletedAt: '2026-01-01',
            tasks: [{ id: 500, name: 'victim' }], userId: 3, members: 'x',
        };

        it.each(['create', 'update'] as const)('%s keeps only the allowed scalar fields and drops tasks/ids/company', (mode) => {
            const ctx = mode === 'create' ? createCtx() : updateCtx();
            expect(sanitizeTaskProjectWrite(body, mode, ctx)).toEqual({
                name: 'n', logo: 'l', description: 'd', slackChannel: 's', isPrivate: 1,
            });
        });

        it('omits fields that are not present', () => {
            expect(sanitizeTaskProjectWrite({ name: 'n' }, 'update', updateCtx())).toEqual({ name: 'n' });
        });

        it('rejects a non-object body', () => {
            expect(() => sanitizeTaskProjectWrite(null, 'update', updateCtx())).toThrow(BadRequestException);
            expect(() => sanitizeTaskProjectWrite([], 'update', updateCtx())).toThrow(BadRequestException);
        });

        it.each(['taskProjectPermissions', 'projectPhasesRelations', 'phases'])('rejects a non-array %s', (field) => {
            expect(() => sanitizeTaskProjectWrite({ [field]: { id: 1 } }, 'update', updateCtx())).toThrow(BadRequestException);
        });
    });

    describe('taskProjectPermissions', () => {
        it('update: keeps only {id, userId, permission}, forces projectId, drops nested project/user', () => {
            const result = sanitizeTaskProjectWrite({
                taskProjectPermissions: [
                    { id: 10, projectId: 2, userId: 7, permission: 'read', project: { id: 2, companyId: 9 }, user: { id: 9, role: 'admin' } },
                    { userId: 8, permission: null, project: { id: 2 } },
                ],
            }, 'update', updateCtx());
            expect(result.taskProjectPermissions).toEqual([
                { id: 10, projectId: PROJECT, userId: 7, permission: 'read' },
                { projectId: PROJECT, userId: 8, permission: null },
            ]);
        });

        it('create: strips ids and projectId, drops nested objects', () => {
            const result = sanitizeTaskProjectWrite({
                taskProjectPermissions: [{ id: 10, projectId: 2, userId: 7, permission: 'write', project: { id: 2 } }],
            }, 'create', createCtx());
            expect(result.taskProjectPermissions).toEqual([{ userId: 7, permission: 'write' }]);
        });

        it('omitted permission stays omitted (null semantics left to the column default)', () => {
            const result = sanitizeTaskProjectWrite({ taskProjectPermissions: [{ userId: 7 }] }, 'create', createCtx());
            expect(result.taskProjectPermissions).toEqual([{ userId: 7 }]);
        });

        it.each(['create', 'update'] as const)('%s: userId of another company → 403', (mode) => {
            const ctx = mode === 'create' ? createCtx() : updateCtx();
            expect(() => sanitizeTaskProjectWrite({ taskProjectPermissions: [{ userId: 99, permission: 'read' }] }, mode, ctx))
                .toThrow(ForbiddenException);
        });

        it('missing or malformed userId → 400', () => {
            expect(() => sanitizeTaskProjectWrite({ taskProjectPermissions: [{ permission: 'read' }] }, 'update', updateCtx()))
                .toThrow(BadRequestException);
            expect(() => sanitizeTaskProjectWrite({ taskProjectPermissions: [{ userId: 'x' }] }, 'update', updateCtx()))
                .toThrow(BadRequestException);
        });

        it('accepts numeric-string ids and userIds', () => {
            const result = sanitizeTaskProjectWrite({ taskProjectPermissions: [{ id: '10', userId: '7' }] }, 'update', updateCtx());
            expect(result.taskProjectPermissions).toEqual([{ id: 10, projectId: PROJECT, userId: 7 }]);
        });

        it('invalid permission value → 400', () => {
            expect(() => sanitizeTaskProjectWrite({ taskProjectPermissions: [{ userId: 7, permission: 'owner' }] }, 'update', updateCtx()))
                .toThrow(BadRequestException);
        });

        it('update: id of another project\'s permission row → 403', () => {
            expect(() => sanitizeTaskProjectWrite({ taskProjectPermissions: [{ id: 99, userId: 7, permission: 'admin' }] }, 'update', updateCtx()))
                .toThrow(ForbiddenException);
        });

        it('update: malformed id → 403', () => {
            expect(() => sanitizeTaskProjectWrite({ taskProjectPermissions: [{ id: 'abc', userId: 7 }] }, 'update', updateCtx()))
                .toThrow(ForbiddenException);
        });
    });

    describe('projectPhasesRelations', () => {
        it('update: keeps only {id, phaseId, orderId}, forces projectId, drops nested project/phase', () => {
            const result = sanitizeTaskProjectWrite({
                projectPhasesRelations: [
                    { id: 20, projectId: 2, phaseId: 30, orderId: 2, project: { id: 2 }, phase: { id: 77, tasks: [{ id: 500 }] } },
                    { phaseId: 31, orderId: 3, project: { id: 2 } },
                ],
            }, 'update', updateCtx());
            expect(result.projectPhasesRelations).toEqual([
                { id: 20, projectId: PROJECT, phaseId: 30, orderId: 2 },
                { projectId: PROJECT, phaseId: 31, orderId: 3 },
            ]);
        });

        it('update: existing entry without phaseId keeps the stored phase', () => {
            const result = sanitizeTaskProjectWrite({ projectPhasesRelations: [{ id: 21, orderId: 1 }] }, 'update', updateCtx());
            expect(result.projectPhasesRelations).toEqual([{ id: 21, projectId: PROJECT, phaseId: 31, orderId: 1 }]);
        });

        it('update: existing entry with a changed phaseId → 403', () => {
            expect(() => sanitizeTaskProjectWrite({ projectPhasesRelations: [{ id: 20, phaseId: 31 }] }, 'update', updateCtx()))
                .toThrow(ForbiddenException);
            expect(() => sanitizeTaskProjectWrite({ projectPhasesRelations: [{ id: 20, phaseId: 77 }] }, 'update', updateCtx()))
                .toThrow(ForbiddenException);
        });

        it('update: id of another project\'s relation row → 403', () => {
            expect(() => sanitizeTaskProjectWrite({ projectPhasesRelations: [{ id: 99, phaseId: 30 }] }, 'update', updateCtx()))
                .toThrow(ForbiddenException);
        });

        it('update: new entry referencing a phase not linked to this project → 403', () => {
            expect(() => sanitizeTaskProjectWrite({ projectPhasesRelations: [{ phaseId: 77, orderId: 1 }] }, 'update', updateCtx()))
                .toThrow(ForbiddenException);
        });

        it('update: new entry without a phaseId → 400', () => {
            expect(() => sanitizeTaskProjectWrite({ projectPhasesRelations: [{ orderId: 1 }] }, 'update', updateCtx()))
                .toThrow(BadRequestException);
        });

        it('create: an entry referencing an existing phase → 403', () => {
            expect(() => sanitizeTaskProjectWrite({ projectPhasesRelations: [{ phaseId: 30, orderId: 1 }] }, 'create', createCtx()))
                .toThrow(ForbiddenException);
        });

        it('create: strips ids/projectId of phase-less entries', () => {
            const result = sanitizeTaskProjectWrite({ projectPhasesRelations: [{ id: 20, projectId: 2, orderId: 1, project: { id: 2 } }] }, 'create', createCtx());
            expect(result.projectPhasesRelations).toEqual([{ orderId: 1 }]);
        });

        it('malformed orderId → 400', () => {
            expect(() => sanitizeTaskProjectWrite({ projectPhasesRelations: [{ id: 20, orderId: 'x' }] }, 'update', updateCtx()))
                .toThrow(BadRequestException);
        });
    });

    describe('phases', () => {
        it('update: keeps only {id, name, isMuted}; nested tasks/relations/taskProject dropped', () => {
            const result = sanitizeTaskProjectWrite({
                phases: [
                    { id: 30, name: 'ToDo', isMuted: true, tasks: [{ id: 500 }], projectPhasesRelations: [{ id: 99 }], taskProject: { id: 2 }, orderInPhases: [] },
                    { name: 'New', tasks: [{ id: 501, name: 'victim' }] },
                ],
            }, 'update', updateCtx());
            expect(result.phases).toEqual([
                { id: 30, name: 'ToDo', isMuted: true },
                { name: 'New' },
            ]);
        });

        it('create: strips ids and nested tasks', () => {
            const result = sanitizeTaskProjectWrite({
                phases: [{ id: 30, name: 'ToDo', tasks: [{ id: 500 }] }, { name: 'Done', isMuted: false }],
            }, 'create', createCtx());
            expect(result.phases).toEqual([{ name: 'ToDo' }, { name: 'Done', isMuted: false }]);
        });

        it('update: phase not linked to this project → 403', () => {
            expect(() => sanitizeTaskProjectWrite({ phases: [{ id: 77, name: 'Foreign' }] }, 'update', updateCtx()))
                .toThrow(ForbiddenException);
        });

        it('invalid name/isMuted types → 400', () => {
            expect(() => sanitizeTaskProjectWrite({ phases: [{ name: 5 }] }, 'create', createCtx())).toThrow(BadRequestException);
            expect(() => sanitizeTaskProjectWrite({ phases: [{ name: 'a', isMuted: 'yes' }] }, 'create', createCtx())).toThrow(BadRequestException);
        });
    });
});

describe('sanitizeTaskProjectWrite as a write-level member', () => {
    const writeCtx = () => updateCtx({ callerLevel: 'write' });
    const reorder = [{ id: 20, phaseId: 30, orderId: 2 }, { id: 21, phaseId: 31, orderId: 1 }];

    it('keeps only the reordered relations', () => {
        expect(sanitizeTaskProjectWrite({ projectPhasesRelations: reorder }, 'update', writeCtx())).toEqual({
            projectPhasesRelations: [
                { id: 20, phaseId: 30, projectId: PROJECT, orderId: 2 },
                { id: 21, phaseId: 31, projectId: PROJECT, orderId: 1 },
            ],
        });
    });

    it('accepts the whole project object when only the order differs', () => {
        const whole = {
            id: 1, companyId: 4, name: 'Stored', logo: null, description: 'Desc', slackChannel: undefined, isPrivate: 0,
            taskProjectPermissions: [
                { id: 10, userId: 7, permission: 'admin', user: { id: 7 } },
                { id: 11, userId: 8, permission: null },
            ],
            projectPhasesRelations: reorder.map((r) => ({ ...r, phase: { id: r.phaseId }, project: { id: 1 } })),
            phases: [{ id: 30, name: 'ToDo', isMuted: false }],
        };
        expect(sanitizeTaskProjectWrite(whole, 'update', writeCtx())).toEqual({
            projectPhasesRelations: [
                { id: 20, phaseId: 30, projectId: PROJECT, orderId: 2 },
                { id: 21, phaseId: 31, projectId: PROJECT, orderId: 1 },
            ],
        });
    });

    it.each([
        ['name', { name: 'Renamed' }],
        ['logo', { logo: 'x.png' }],
        ['description', { description: 'other' }],
        ['slackChannel', { slackChannel: '#c' }],
        ['isPrivate', { isPrivate: 1 }],
    ])('403 when %s changes', (_field, patch) => {
        expect(() => sanitizeTaskProjectWrite({ ...patch, projectPhasesRelations: reorder }, 'update', writeCtx()))
            .toThrow(ForbiddenException);
    });

    it('403 when a member is added, removed or re-levelled', () => {
        const run = (taskProjectPermissions: unknown[]) =>
            () => sanitizeTaskProjectWrite({ taskProjectPermissions }, 'update', writeCtx());
        expect(run([{ id: 10, userId: 7, permission: 'admin' }, { id: 11, userId: 8, permission: null }, { userId: 7, permission: 'read' }])).toThrow(ForbiddenException);
        expect(run([{ id: 10, userId: 7, permission: 'admin' }])).toThrow(ForbiddenException);
        expect(run([{ id: 10, userId: 7, permission: 'write' }, { id: 11, userId: 8, permission: null }])).toThrow(ForbiddenException);
    });

    it('403 when a phase relation is added or removed', () => {
        expect(() => sanitizeTaskProjectWrite({ projectPhasesRelations: [reorder[0]] }, 'update', writeCtx()))
            .toThrow(ForbiddenException);
        expect(() => sanitizeTaskProjectWrite({ projectPhasesRelations: [...reorder, { phaseId: 30, orderId: 3 }] }, 'update', writeCtx()))
            .toThrow(ForbiddenException);
    });

    it('403 when phases are added or changed', () => {
        expect(() => sanitizeTaskProjectWrite({ phases: [{ name: 'New' }] }, 'update', writeCtx())).toThrow(ForbiddenException);
        expect(() => sanitizeTaskProjectWrite({ phases: [{ id: 30, name: 'Renamed' }] }, 'update', writeCtx())).toThrow(ForbiddenException);
        expect(() => sanitizeTaskProjectWrite({ phases: [{ id: 30, isMuted: true }] }, 'update', writeCtx())).toThrow(ForbiddenException);
    });

    it('fails closed when the caller level is missing', () => {
        expect(() => sanitizeTaskProjectWrite({ name: 'x' }, 'update', updateCtx({ callerLevel: undefined }))).toThrow(ForbiddenException);
    });

    it('admin keeps full behaviour', () => {
        expect(sanitizeTaskProjectWrite({ name: 'Renamed' }, 'update', updateCtx())).toEqual({ name: 'Renamed' });
    });
});

describe('referencedUserIds', () => {
    it('collects distinct valid permission userIds and ignores the rest', () => {
        expect(referencedUserIds({ taskProjectPermissions: [{ userId: 7 }, { userId: '8' }, { userId: 7 }, { userId: 'x' }, {}] }))
            .toEqual([7, 8]);
    });

    it('[] when there are no permissions or the body is malformed', () => {
        expect(referencedUserIds({})).toEqual([]);
        expect(referencedUserIds(null)).toEqual([]);
        expect(referencedUserIds({ taskProjectPermissions: 'x' })).toEqual([]);
    });
});
