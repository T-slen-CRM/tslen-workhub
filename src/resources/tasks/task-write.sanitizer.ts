import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ProjectPermissionLevel } from '@tslen-workhub/shared';
import { Caller } from '../../common/access/access.types';
import { isSuperadmin } from '../../common/access/tenant.util';
import { meetsLevel } from '../task-project/project-access';

/**
 * What a task create/update is allowed to persist. Everything not listed
 * here (id, timestamps, createdBy/createdByName from the body, nested
 * `project`/`phases`/`orderInPhases`/`comments`/`user`/`task` objects, UI
 * extras such as url/phaseName) is dropped, so the cascaded save can only
 * touch this task's own assignment rows and the caller's own unattached
 * uploads, whatever TypeORM does with related ids and nested objects.
 */
export interface SanitizedAssignment {
    id?: number;
    userId: number;
    taskId?: number;
}

export interface SanitizedAttachmentRef {
    id: number;
}

export interface SanitizedTaskWrite {
    title?: unknown;
    description?: unknown;
    priority?: unknown;
    status?: unknown;
    estimate?: unknown;
    label?: unknown;
    assignessEmail?: unknown;
    phaseId?: number | null;
    projectId?: number | null;
    orderId?: number | null;
    taskUserAssignmentRelations?: SanitizedAssignment[];
    taskAttachments?: SanitizedAttachmentRef[];
    /** create only: always the caller. */
    createdBy?: string;
    createdByName?: string | null;
    /** update only: always the caller; used for notifications, not persisted. */
    actorUserId?: number;
}

export interface TaskProjectFacts {
    companyId: number | null;
    /** The caller's effective level on the project (superadmin already as that company's admin). */
    level: ProjectPermissionLevel | null;
}

export interface ExistingTaskFacts {
    id: number;
    projectId: number | null;
    phaseId: number | null;
    /** Company of the task's creator; the owner company of a projectless task. */
    creatorCompanyId: number | null;
    /** Ids of this task's assignment rows. */
    assignmentIds: ReadonlySet<number>;
    /** User ids already assigned to this task (kept on update even if since deactivated). */
    assigneeUserIds: ReadonlySet<number>;
    /** Ids of the attachments already on this task. */
    attachmentIds: ReadonlySet<number>;
}

/** DB facts the sanitizer checks against; loaded by the service right before calling it. */
export interface TaskWriteContext {
    /** The task being updated; null on create. */
    existing: ExistingTaskFacts | null;
    /** The caller's display name (first + last) from their DB row. */
    callerName: string | null;
    /** Referenced projects (body and existing); a project missing here is unknown. */
    projects: ReadonlyMap<number, TaskProjectFacts>;
    /** Referenced phase → projects it is linked to (projectPhasesRelation). */
    phaseProjectIds: ReadonlyMap<number, ReadonlySet<number>>;
    /** Referenced assignee user ids that are active users → their companyId. */
    activeUserCompanyIds: ReadonlyMap<number, number | null>;
    /** Referenced attachment ids that are unattached (taskId null) and uploaded by the caller. */
    claimableAttachmentIds: ReadonlySet<number>;
}

export type TaskWriteMode = 'create' | 'update';

const SCALAR_FIELDS = ['title', 'description', 'priority', 'status', 'estimate', 'label', 'assignessEmail'] as const;

type Entry = Record<string, unknown>;

function isObject (value: unknown): value is Entry {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toPositiveInt (value: unknown): number | null {
    if (typeof value !== 'number' && typeof value !== 'string') {
        return null;
    }
    if (typeof value === 'string' && value.trim() === '') {
        return null;
    }
    const n = Number(value);
    return Number.isInteger(n) && n > 0 ? n : null;
}

function entries (body: Entry, field: string): Entry[] | undefined {
    const value = body[field];
    if (value === undefined || value === null) {
        return undefined;
    }
    if (!Array.isArray(value) || !value.every(isObject)) {
        throw new BadRequestException(`${field} must be an array of objects`);
    }
    return value;
}

/** A nullable positive id field: undefined when absent, null when null. */
function optionalId (body: Entry, field: string): number | null | undefined {
    const value = body[field];
    if (value === undefined || value === null) {
        return value as undefined | null;
    }
    const id = toPositiveInt(value);
    if (id === null) {
        throw new BadRequestException(`${field} must be a positive integer`);
    }
    return id;
}

function project (ctx: TaskWriteContext, projectId: number): TaskProjectFacts {
    const facts = ctx.projects.get(projectId);
    if (!facts) {
        throw new NotFoundException();
    }
    return facts;
}

/** The resulting projectId; enforces the move rules on update. */
function resolveProject (body: Entry, mode: TaskWriteMode, caller: Caller, ctx: TaskWriteContext, out: SanitizedTaskWrite): number | null {
    const requested = optionalId(body, 'projectId');
    if (mode === 'create') {
        if (requested === undefined || requested === null) {
            if (requested === null) {
                out.projectId = null;
            }
            return null;
        }
        project(ctx, requested);
        out.projectId = requested;
        return requested;
    }

    const existing = ctx.existing;
    if (requested === undefined || requested === null || requested === existing.projectId) {
        return existing.projectId;
    }
    const target = project(ctx, requested);
    // Another company's project is indistinguishable from an unknown one.
    if (!isSuperadmin(caller) && (target.companyId === null || target.companyId !== caller.companyId)) {
        throw new NotFoundException();
    }
    if (!meetsLevel(target.level, 'write')) {
        throw new ForbiddenException();
    }
    let sourceCompanyId = existing.creatorCompanyId;
    if (existing.projectId !== null) {
        const source = project(ctx, existing.projectId);
        if (!meetsLevel(source.level, 'write')) {
            throw new ForbiddenException();
        }
        sourceCompanyId = source.companyId;
    }
    // Moving across companies would drag this task's assignees and attachments along.
    if (target.companyId === null || target.companyId !== sourceCompanyId) {
        throw new ForbiddenException();
    }
    out.projectId = requested;
    return requested;
}

/** R19: a non-null phase must be linked to the task's resulting project; projectless tasks have no phase. */
function resolvePhase (body: Entry, mode: TaskWriteMode, ctx: TaskWriteContext, projectId: number | null, out: SanitizedTaskWrite): void {
    const requested = optionalId(body, 'phaseId');
    if (requested !== undefined) {
        out.phaseId = requested;
    }
    const phaseId = requested !== undefined ? requested : (ctx.existing?.phaseId ?? null);
    if (mode === 'update' && phaseId === ctx.existing.phaseId && projectId === ctx.existing.projectId) {
        // Nothing about the task's placement changes.
        return;
    }
    if (phaseId === null) {
        return;
    }
    if (projectId === null || !ctx.phaseProjectIds.get(phaseId)?.has(projectId)) {
        throw new ForbiddenException();
    }
}

function sanitizeOrderId (body: Entry, out: SanitizedTaskWrite): void {
    if (body.orderId === undefined) {
        return;
    }
    if (body.orderId !== null && !Number.isInteger(Number(body.orderId))) {
        throw new BadRequestException('orderId must be an integer');
    }
    out.orderId = body.orderId === null ? null : Number(body.orderId);
}

function sanitizeAssignment (
    entry: Entry,
    mode: TaskWriteMode,
    ctx: TaskWriteContext,
    companyId: number | null,
): SanitizedAssignment {
    const userId = toPositiveInt(entry.userId);
    if (userId === null) {
        throw new BadRequestException('taskUserAssignmentRelations[].userId must be a positive integer');
    }
    // R22: an assignee already on this task stays assignable on update even
    // after leaving/deactivation, so the edit dialog (which echoes the full
    // list) keeps working; only newly added users must be active and in the company.
    const alreadyAssigned = mode === 'update' && ctx.existing.assigneeUserIds.has(userId);
    if (!alreadyAssigned
        && (companyId === null || !ctx.activeUserCompanyIds.has(userId) || ctx.activeUserCompanyIds.get(userId) !== companyId)) {
        throw new ForbiddenException();
    }
    const out: SanitizedAssignment = { userId };
    if (mode === 'update') {
        if (entry.id !== undefined && entry.id !== null) {
            const id = toPositiveInt(entry.id);
            if (id === null || !ctx.existing.assignmentIds.has(id)) {
                throw new ForbiddenException();
            }
            out.id = id;
        }
        out.taskId = ctx.existing.id;
    }
    // On create every row is new; an id would point at another task's row, so it is dropped.
    return out;
}

function sanitizeAttachment (entry: Entry, ctx: TaskWriteContext): SanitizedAttachmentRef {
    const id = toPositiveInt(entry.id);
    // Attachments are created only by the upload route; the body may only reference them.
    if (id === null) {
        throw new ForbiddenException();
    }
    const onThisTask = ctx.existing?.attachmentIds.has(id) ?? false;
    if (!onThisTask && !ctx.claimableAttachmentIds.has(id)) {
        throw new ForbiddenException();
    }
    return { id };
}

/**
 * Reduce a task create/update body to the allowlisted shape, throwing 404
 * for an unknown / other-company target project, 403 for any reference to
 * rows, users or phases outside this task / its project / its company, and
 * 400 for malformed input. Pure: all DB facts come in through `ctx`.
 */
export function sanitizeTaskWrite (
    body: Record<string, unknown>,
    mode: TaskWriteMode,
    caller: Caller,
    ctx: TaskWriteContext,
): SanitizedTaskWrite {
    if (!isObject(body)) {
        throw new BadRequestException('body must be an object');
    }
    if (mode === 'update' && !ctx.existing) {
        throw new NotFoundException();
    }
    const out: SanitizedTaskWrite = {};
    for (const field of SCALAR_FIELDS) {
        if (body[field] !== undefined) {
            out[field] = body[field];
        }
    }

    const projectId = resolveProject(body, mode, caller, ctx, out);
    resolvePhase(body, mode, ctx, projectId, out);
    sanitizeOrderId(body, out);

    const assignments = entries(body, 'taskUserAssignmentRelations');
    if (assignments) {
        let companyId: number | null;
        if (projectId !== null) {
            companyId = project(ctx, projectId).companyId;
        } else {
            companyId = mode === 'create' ? caller.companyId : ctx.existing.creatorCompanyId;
        }
        out.taskUserAssignmentRelations = assignments.map((entry) => sanitizeAssignment(entry, mode, ctx, companyId));
    }

    const attachments = entries(body, 'taskAttachments');
    if (attachments) {
        out.taskAttachments = attachments.map((entry) => sanitizeAttachment(entry, ctx));
    }

    if (mode === 'create') {
        out.createdBy = String(caller.id);
        out.createdByName = ctx.callerName;
    } else {
        out.actorUserId = caller.id;
    }
    return out;
}

export interface TaskWriteReferences {
    projectId: number | null;
    phaseId: number | null;
    userIds: number[];
    attachmentIds: number[];
}

/** Distinct valid ids a body references, for loading the context. */
export function referencedTaskWriteIds (body: unknown): TaskWriteReferences {
    const refs: TaskWriteReferences = { projectId: null, phaseId: null, userIds: [], attachmentIds: [] };
    if (!isObject(body)) {
        return refs;
    }
    refs.projectId = toPositiveInt(body.projectId);
    refs.phaseId = toPositiveInt(body.phaseId);
    const collect = (field: string, key: string): number[] => {
        const value = body[field];
        if (!Array.isArray(value)) {
            return [];
        }
        const ids = new Set<number>();
        for (const entry of value) {
            const id = isObject(entry) ? toPositiveInt(entry[key]) : null;
            if (id !== null) {
                ids.add(id);
            }
        }
        return [...ids];
    };
    refs.userIds = collect('taskUserAssignmentRelations', 'userId');
    refs.attachmentIds = collect('taskAttachments', 'id');
    return refs;
}
