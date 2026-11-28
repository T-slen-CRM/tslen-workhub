import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Role } from '@tslen-workhub/shared';
import { Caller } from '../../../../src/common/access/access.types';
import {
    referencedTaskWriteIds,
    sanitizeTaskWrite,
    TaskWriteContext,
} from '../../../../src/resources/tasks/task-write.sanitizer';

describe('sanitizeTaskWrite', () => {
    const caller: Caller = { id: 7, role: Role.User, companyId: 1, email: 'user@example.com' };

    /** Project 10 and 11 (company 1, caller has write), 12 (company 1, read only), 20 (company 2). */
    function ctx (overrides: Partial<TaskWriteContext> = {}): TaskWriteContext {
        return {
            existing: null,
            callerName: 'Jane Doe',
            projects: new Map([
                [10, { companyId: 1, level: 'write' }],
                [11, { companyId: 1, level: 'admin' }],
                [12, { companyId: 1, level: 'read' }],
                [20, { companyId: 2, level: null }],
            ]),
            phaseProjectIds: new Map([
                [100, new Set([10])],
                [101, new Set([11])],
                [102, new Set([10, 11])],
            ]),
            activeUserCompanyIds: new Map([
                [7, 1],
                [8, 1],
                [9, 2],
            ]),
            claimableAttachmentIds: new Set([500]),
            ...overrides,
        };
    }

    function existing (overrides: Partial<NonNullable<TaskWriteContext['existing']>> = {}): TaskWriteContext['existing'] {
        return {
            id: 1,
            projectId: 10,
            phaseId: 100,
            creatorCompanyId: 1,
            assignmentIds: new Set([30]),
            assigneeUserIds: new Set([66]),
            attachmentIds: new Set([400]),
            ...overrides,
        };
    }

    describe('allowlist', () => {
        it('keeps only the allowlisted top-level fields and drops everything else', () => {
            const body = {
                id: 999,
                title: 'T',
                description: 'D',
                priority: 'high',
                status: 'inProgress',
                estimate: '2026-12-01T00:00:00.000Z',
                label: 'bug',
                assignessEmail: 'a@example.com',
                phaseId: 100,
                projectId: 10,
                orderId: 3,
                createdAt: '2020-01-01',
                updatedAt: '2020-01-01',
                createdBy: '1',
                createdByName: 'Forged Name',
                actorUserId: 1,
                project: { id: 20, companyId: 2 },
                phases: { id: 200 },
                orderInPhases: { id: 1, taskId: 5 },
                comments: [{ id: 1 }],
                url: '/tasks',
                slackChannelAlert: '#x',
                createMeetingSpace: true,
                phaseName: 'P',
                projectName: 'Q',
            };

            const out = sanitizeTaskWrite(body, 'create', caller, ctx());

            expect(out).toEqual({
                title: 'T',
                description: 'D',
                priority: 'high',
                status: 'inProgress',
                estimate: '2026-12-01T00:00:00.000Z',
                label: 'bug',
                assignessEmail: 'a@example.com',
                phaseId: 100,
                projectId: 10,
                orderId: 3,
                createdBy: '7',
                createdByName: 'Jane Doe',
            });
        });

        it('rejects a non-object body', () => {
            expect(() => sanitizeTaskWrite([] as never, 'create', caller, ctx())).toThrow(BadRequestException);
        });
    });

    describe('forced fields', () => {
        it('on create forces createdBy/createdByName from the caller, ignoring the body', () => {
            const out = sanitizeTaskWrite({ title: 'T', createdBy: 'boss@example.com', createdByName: 'Boss' }, 'create', caller, ctx());

            expect(out.createdBy).toBe('7');
            expect(out.createdByName).toBe('Jane Doe');
            expect(out).not.toHaveProperty('actorUserId');
        });

        it('on update forces actorUserId to the caller and never writes createdBy/createdByName', () => {
            const out = sanitizeTaskWrite(
                { title: 'T', actorUserId: 99, createdBy: '99', createdByName: 'Forged' },
                'update', caller, ctx({ existing: existing() }),
            );

            expect(out.actorUserId).toBe(7);
            expect(out).not.toHaveProperty('createdBy');
            expect(out).not.toHaveProperty('createdByName');
        });
    });

    describe('projectId', () => {
        it('on create keeps the given project (authorized by the gateway policy)', () => {
            expect(sanitizeTaskWrite({ projectId: 10 }, 'create', caller, ctx()).projectId).toBe(10);
        });

        it('on create answers 404 for a project missing from the context', () => {
            expect(() => sanitizeTaskWrite({ projectId: 77 }, 'create', caller, ctx())).toThrow(NotFoundException);
        });

        it('on create rejects a malformed projectId', () => {
            expect(() => sanitizeTaskWrite({ projectId: 'abc' }, 'create', caller, ctx())).toThrow(BadRequestException);
        });

        it('on update keeps the existing project when projectId is null or absent', () => {
            const a = sanitizeTaskWrite({ projectId: null }, 'update', caller, ctx({ existing: existing() }));
            const b = sanitizeTaskWrite({ title: 'x' }, 'update', caller, ctx({ existing: existing() }));

            expect(a).not.toHaveProperty('projectId');
            expect(b).not.toHaveProperty('projectId');
        });

        it('on update allows moving between two projects the caller can write', () => {
            const out = sanitizeTaskWrite({ projectId: 11, phaseId: 101 }, 'update', caller, ctx({ existing: existing() }));

            expect(out.projectId).toBe(11);
        });

        it('on update forbids moving into a project the caller can only read', () => {
            expect(() => sanitizeTaskWrite({ projectId: 12, phaseId: null }, 'update', caller, ctx({ existing: existing() })))
                .toThrow(ForbiddenException);
        });

        it('on update forbids moving out of a project the caller can only read', () => {
            expect(() => sanitizeTaskWrite(
                { projectId: 11, phaseId: 101 }, 'update', caller, ctx({ existing: existing({ projectId: 12, phaseId: null }) }),
            )).toThrow(ForbiddenException);
        });

        it('on update answers 404 for another company\'s project or an unknown one', () => {
            expect(() => sanitizeTaskWrite({ projectId: 20, phaseId: null }, 'update', caller, ctx({ existing: existing() })))
                .toThrow(NotFoundException);
            expect(() => sanitizeTaskWrite({ projectId: 77, phaseId: null }, 'update', caller, ctx({ existing: existing() })))
                .toThrow(NotFoundException);
        });

        it('on update forbids a cross-company move even when the caller can write both (superadmin)', () => {
            const projects = new Map([
                [10, { companyId: 1, level: 'admin' as const }],
                [20, { companyId: 2, level: 'admin' as const }],
            ]);
            const superadmin: Caller = { id: 1, role: Role.Superadmin, companyId: null, email: 'root@example.com' };

            expect(() => sanitizeTaskWrite(
                { projectId: 20, phaseId: null }, 'update', superadmin, ctx({ existing: existing(), projects }),
            )).toThrow(ForbiddenException);
        });

        it('on update lets a projectless task move into a writable project of its creator\'s company', () => {
            const out = sanitizeTaskWrite(
                { projectId: 10, phaseId: 100 }, 'update', caller, ctx({ existing: existing({ projectId: null, phaseId: null }) }),
            );

            expect(out.projectId).toBe(10);
        });
    });

    describe('R19 phase link', () => {
        it('accepts a phase linked to the resulting project', () => {
            expect(sanitizeTaskWrite({ projectId: 10, phaseId: 102 }, 'create', caller, ctx()).phaseId).toBe(102);
        });

        it('forbids a phase not linked to the resulting project', () => {
            expect(() => sanitizeTaskWrite({ projectId: 10, phaseId: 101 }, 'create', caller, ctx())).toThrow(ForbiddenException);
        });

        it('forbids an unknown phase', () => {
            expect(() => sanitizeTaskWrite({ projectId: 10, phaseId: 999 }, 'create', caller, ctx())).toThrow(ForbiddenException);
        });

        it('forbids a phase on a projectless task', () => {
            expect(() => sanitizeTaskWrite({ phaseId: 100 }, 'create', caller, ctx())).toThrow(ForbiddenException);
        });

        it('allows a null phase on a projectless task', () => {
            expect(sanitizeTaskWrite({ phaseId: null, title: 'x' }, 'create', caller, ctx()).phaseId).toBeNull();
        });

        it('on update checks the body phase against the existing project', () => {
            expect(() => sanitizeTaskWrite({ phaseId: 101 }, 'update', caller, ctx({ existing: existing() })))
                .toThrow(ForbiddenException);
            expect(sanitizeTaskWrite({ phaseId: 102 }, 'update', caller, ctx({ existing: existing() })).phaseId).toBe(102);
        });

        it('on update checks the kept phase against a new project', () => {
            expect(() => sanitizeTaskWrite({ projectId: 11 }, 'update', caller, ctx({ existing: existing({ phaseId: 100 }) })))
                .toThrow(ForbiddenException);
        });
    });

    describe('taskUserAssignmentRelations', () => {
        it('keeps only {id?, userId} and drops nested user/task objects', () => {
            const out = sanitizeTaskWrite({
                projectId: 10,
                taskUserAssignmentRelations: [
                    { userId: 8, taskId: 555, user: { id: 9, companyId: 2 }, task: { id: 555 } },
                ],
            }, 'create', caller, ctx());

            expect(out.taskUserAssignmentRelations).toEqual([{ userId: 8 }]);
        });

        it('on update forces taskId and keeps an own row id', () => {
            const out = sanitizeTaskWrite({
                taskUserAssignmentRelations: [{ id: 30, userId: 8, taskId: 555 }, { userId: 7 }],
            }, 'update', caller, ctx({ existing: existing() }));

            expect(out.taskUserAssignmentRelations).toEqual([
                { id: 30, userId: 8, taskId: 1 },
                { userId: 7, taskId: 1 },
            ]);
        });

        it('forbids another task\'s assignment row id on update', () => {
            expect(() => sanitizeTaskWrite({
                taskUserAssignmentRelations: [{ id: 31, userId: 8 }],
            }, 'update', caller, ctx({ existing: existing() }))).toThrow(ForbiddenException);
        });

        it('forbids a user of another company', () => {
            expect(() => sanitizeTaskWrite({
                projectId: 10, taskUserAssignmentRelations: [{ userId: 9 }],
            }, 'create', caller, ctx())).toThrow(ForbiddenException);
        });

        it('forbids an inactive or unknown user (missing from the active-user facts)', () => {
            expect(() => sanitizeTaskWrite({
                projectId: 10, taskUserAssignmentRelations: [{ userId: 66 }],
            }, 'create', caller, ctx())).toThrow(ForbiddenException);
        });

        it('checks projectless assignees against the creator\'s company', () => {
            const out = sanitizeTaskWrite({ taskUserAssignmentRelations: [{ userId: 8 }] }, 'create', caller, ctx());
            expect(out.taskUserAssignmentRelations).toEqual([{ userId: 8 }]);

            expect(() => sanitizeTaskWrite(
                { taskUserAssignmentRelations: [{ userId: 8 }] },
                'update', caller, ctx({ existing: existing({ projectId: null, phaseId: null, creatorCompanyId: 2 }) }),
            )).toThrow(ForbiddenException);
        });

        it('never accepts an assignee for a company-less creator', () => {
            const orphan: Caller = { ...caller, companyId: null };
            expect(() => sanitizeTaskWrite({ taskUserAssignmentRelations: [{ userId: 8 }] }, 'create', orphan, ctx()))
                .toThrow(ForbiddenException);
        });

        it('on update keeps an already-assigned inactive/departed user (R22) alongside a title change', () => {
            const out = sanitizeTaskWrite({
                title: 'Renamed',
                taskUserAssignmentRelations: [{ id: 30, userId: 66, user: { id: 66 } }],
            }, 'update', caller, ctx({ existing: existing() }));

            expect(out.title).toBe('Renamed');
            expect(out.taskUserAssignmentRelations).toEqual([{ id: 30, userId: 66, taskId: 1 }]);
        });

        it('on update still forbids a newly added inactive or other-company user', () => {
            expect(() => sanitizeTaskWrite({
                taskUserAssignmentRelations: [{ id: 30, userId: 66 }, { userId: 67 }],
            }, 'update', caller, ctx({ existing: existing() }))).toThrow(ForbiddenException);
            expect(() => sanitizeTaskWrite({
                taskUserAssignmentRelations: [{ userId: 9 }],
            }, 'update', caller, ctx({ existing: existing() }))).toThrow(ForbiddenException);
        });

        it('on update still forbids another task\'s row id for an existing assignee', () => {
            expect(() => sanitizeTaskWrite({
                taskUserAssignmentRelations: [{ id: 31, userId: 66 }],
            }, 'update', caller, ctx({ existing: existing() }))).toThrow(ForbiddenException);
        });

        it('on create forbids an inactive user', () => {
            expect(() => sanitizeTaskWrite({
                projectId: 10, taskUserAssignmentRelations: [{ userId: 66 }],
            }, 'create', caller, ctx())).toThrow(ForbiddenException);
        });

        it('rejects a missing userId', () => {
            expect(() => sanitizeTaskWrite({ projectId: 10, taskUserAssignmentRelations: [{}] }, 'create', caller, ctx()))
                .toThrow(BadRequestException);
        });
    });

    describe('taskAttachments', () => {
        it('reduces each entry to {id} for an unattached attachment the caller uploaded', () => {
            const out = sanitizeTaskWrite({
                taskAttachments: [{ id: 500, taskId: 3, url: 'http://evil.example.com/x', name: 'x', uploadedBy: 1 }],
            }, 'create', caller, ctx());

            expect(out.taskAttachments).toEqual([{ id: 500 }]);
        });

        it('on update accepts an attachment already on this task', () => {
            const out = sanitizeTaskWrite({ taskAttachments: [{ id: 400 }, { id: 500 }] }, 'update', caller, ctx({ existing: existing() }));

            expect(out.taskAttachments).toEqual([{ id: 400 }, { id: 500 }]);
        });

        it('forbids an attachment of another task / uploader', () => {
            expect(() => sanitizeTaskWrite({ taskAttachments: [{ id: 401 }] }, 'update', caller, ctx({ existing: existing() })))
                .toThrow(ForbiddenException);
            expect(() => sanitizeTaskWrite({ taskAttachments: [{ id: 400 }] }, 'create', caller, ctx()))
                .toThrow(ForbiddenException);
        });

        it('forbids a new attachment row (no id) from the body', () => {
            expect(() => sanitizeTaskWrite({ taskAttachments: [{ url: 'x', originName: 'x' }] }, 'create', caller, ctx()))
                .toThrow(ForbiddenException);
        });
    });

    describe('reorder-shaped update', () => {
        it('keeps orderId and a linked phaseId only', () => {
            const out = sanitizeTaskWrite({ orderId: 4, phaseId: 102 }, 'update', caller, ctx({ existing: existing() }));

            expect(out).toEqual({ orderId: 4, phaseId: 102, actorUserId: 7 });
        });

        it('rejects a non-integer orderId', () => {
            expect(() => sanitizeTaskWrite({ orderId: 'x' }, 'update', caller, ctx({ existing: existing() })))
                .toThrow(BadRequestException);
        });
    });
});

describe('referencedTaskWriteIds', () => {
    it('collects the valid ids a body references', () => {
        expect(referencedTaskWriteIds({
            projectId: 10,
            phaseId: 100,
            taskUserAssignmentRelations: [{ userId: 8 }, { userId: 8 }, { userId: 'x' }, 'bad'],
            taskAttachments: [{ id: 500 }, { id: null }],
        })).toEqual({ projectId: 10, phaseId: 100, userIds: [8], attachmentIds: [500] });
    });

    it('returns empty references for a non-object body', () => {
        expect(referencedTaskWriteIds(null)).toEqual({ projectId: null, phaseId: null, userIds: [], attachmentIds: [] });
    });
});
