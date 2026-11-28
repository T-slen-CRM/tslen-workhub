import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
    referencedProjectIds,
    sanitizeTaskPhaseWrite,
    TaskPhaseWriteContext,
} from '../../../../src/resources/task-phase/task-phase-write.sanitizer';

type Projects = TaskPhaseWriteContext['projects'];

const projects: Projects = new Map([
    [10, { companyId: 1, level: 'write' }],
    [11, { companyId: 1, level: 'admin' }],
    [12, { companyId: 1, level: 'read' }],
    [13, { companyId: 1, level: null }],
    [20, { companyId: 2, level: 'admin' }],
]);

const createCtx: TaskPhaseWriteContext = {
    phaseId: null,
    companyId: null,
    ownRelationIds: new Set(),
    projects,
};

const updateCtx: TaskPhaseWriteContext = {
    phaseId: 5,
    companyId: 1,
    ownRelationIds: new Set([50, 51]),
    projects,
};

describe('sanitizeTaskPhaseWrite', () => {
    describe('create', () => {
        it('keeps name, isMuted and relation {projectId, orderId} only', () => {
            const clean = sanitizeTaskPhaseWrite({
                id: 99,
                name: 'ToDo',
                isMuted: true,
                createdAt: '2020-01-01',
                deletedAt: null,
                updatedAt: '2020-01-01',
                taskProjectId: 20,
                taskProject: { id: 20 },
                orderInPhases: [{ id: 1, taskId: 3 }],
                tasks: [{ id: 7, projectId: 20, name: 'stolen' }],
                projectPhasesRelations: [{
                    id: 77,
                    projectId: 10,
                    orderId: 3,
                    project: { id: 20, companyId: 2 },
                    phase: { id: 8 },
                }],
            }, 'create', createCtx);
            expect(clean).toEqual({
                name: 'ToDo',
                isMuted: true,
                projectPhasesRelations: [{ projectId: 10, orderId: 3 }],
            });
        });

        it('accepts several projects of one company the caller can write', () => {
            const clean = sanitizeTaskPhaseWrite({
                name: 'x',
                projectPhasesRelations: [{ projectId: 10 }, { projectId: '11', orderId: null }],
            }, 'create', createCtx);
            expect(clean.projectPhasesRelations).toEqual([{ projectId: 10 }, { projectId: 11, orderId: null }]);
        });

        it('create without relations is 403', () => {
            expect(() => sanitizeTaskPhaseWrite({ name: 'x' }, 'create', createCtx)).toThrow(ForbiddenException);
            expect(() => sanitizeTaskPhaseWrite({ name: 'x', projectPhasesRelations: [] }, 'create', createCtx))
                .toThrow(ForbiddenException);
            expect(() => sanitizeTaskPhaseWrite({ name: 'x', projectPhasesRelations: null }, 'create', createCtx))
                .toThrow(ForbiddenException);
        });

        it('a project the caller only reads, or is not in, is 403', () => {
            for (const projectId of [12, 13]) {
                expect(() => sanitizeTaskPhaseWrite({ projectPhasesRelations: [{ projectId }] }, 'create', createCtx))
                    .toThrow(ForbiddenException);
            }
        });

        it('an unknown project is 403', () => {
            expect(() => sanitizeTaskPhaseWrite({ projectPhasesRelations: [{ projectId: 404 }] }, 'create', createCtx))
                .toThrow(ForbiddenException);
        });

        it('projects of two companies are 403', () => {
            expect(() => sanitizeTaskPhaseWrite({
                projectPhasesRelations: [{ projectId: 10 }, { projectId: 20 }],
            }, 'create', createCtx)).toThrow(ForbiddenException);
        });

        it('a phaseId pointing at another phase is 403', () => {
            expect(() => sanitizeTaskPhaseWrite({
                projectPhasesRelations: [{ projectId: 10, phaseId: 8 }],
            }, 'create', createCtx)).toThrow(ForbiddenException);
        });
    });

    describe('update', () => {
        it('keeps only name and isMuted when no relations are sent', () => {
            const clean = sanitizeTaskPhaseWrite({
                id: 6,
                name: 'Done',
                isMuted: false,
                tasks: [{ id: 7, phaseId: 5 }],
                taskProjectId: 20,
            }, 'update', updateCtx);
            expect(clean).toEqual({ name: 'Done', isMuted: false });
        });

        it('forces phaseId to this phase and keeps own relation ids', () => {
            const clean = sanitizeTaskPhaseWrite({
                projectPhasesRelations: [
                    { id: 50, projectId: 10, orderId: 2, project: { id: 20 } },
                    { projectId: 11, phaseId: 5 },
                ],
            }, 'update', updateCtx);
            expect(clean.projectPhasesRelations).toEqual([
                { id: 50, projectId: 10, phaseId: 5, orderId: 2 },
                { projectId: 11, phaseId: 5 },
            ]);
        });

        it('a relation id of another phase is 403', () => {
            expect(() => sanitizeTaskPhaseWrite({
                projectPhasesRelations: [{ id: 60, projectId: 10 }],
            }, 'update', updateCtx)).toThrow(ForbiddenException);
        });

        it('a malformed relation id is 403', () => {
            expect(() => sanitizeTaskPhaseWrite({
                projectPhasesRelations: [{ id: 'abc', projectId: 10 }],
            }, 'update', updateCtx)).toThrow(ForbiddenException);
        });

        it('a phaseId of another phase is 403', () => {
            expect(() => sanitizeTaskPhaseWrite({
                projectPhasesRelations: [{ id: 50, projectId: 10, phaseId: 8 }],
            }, 'update', updateCtx)).toThrow(ForbiddenException);
        });

        it('a foreign project is 403', () => {
            for (const projectId of [12, 13, 404]) {
                expect(() => sanitizeTaskPhaseWrite({
                    projectPhasesRelations: [{ id: 50, projectId }],
                }, 'update', updateCtx)).toThrow(ForbiddenException);
            }
        });

        it('a project of another company than the phase is 403', () => {
            expect(() => sanitizeTaskPhaseWrite({
                projectPhasesRelations: [{ projectId: 20 }],
            }, 'update', updateCtx)).toThrow(ForbiddenException);
        });

        it('an empty relation list (would orphan the phase) is 400', () => {
            expect(() => sanitizeTaskPhaseWrite({ projectPhasesRelations: [] }, 'update', updateCtx))
                .toThrow(BadRequestException);
        });
    });

    describe('validation', () => {
        it('rejects malformed input with 400', () => {
            expect(() => sanitizeTaskPhaseWrite('x', 'update', updateCtx)).toThrow(BadRequestException);
            expect(() => sanitizeTaskPhaseWrite({ name: 5 }, 'update', updateCtx)).toThrow(BadRequestException);
            expect(() => sanitizeTaskPhaseWrite({ isMuted: 'yes' }, 'update', updateCtx)).toThrow(BadRequestException);
            expect(() => sanitizeTaskPhaseWrite({ projectPhasesRelations: {} }, 'update', updateCtx))
                .toThrow(BadRequestException);
            expect(() => sanitizeTaskPhaseWrite({ projectPhasesRelations: [{ orderId: 1 }] }, 'update', updateCtx))
                .toThrow(BadRequestException);
            expect(() => sanitizeTaskPhaseWrite({ projectPhasesRelations: [{ projectId: 10, orderId: 'a' }] }, 'create', createCtx))
                .toThrow(BadRequestException);
        });
    });
});

describe('referencedProjectIds', () => {
    it('returns distinct valid project ids', () => {
        expect(referencedProjectIds({
            projectPhasesRelations: [{ projectId: 10 }, { projectId: '11' }, { projectId: 10 }, { projectId: 'x' }, 3],
        })).toEqual([10, 11]);
        expect(referencedProjectIds({})).toEqual([]);
        expect(referencedProjectIds(null)).toEqual([]);
    });
});
