import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ProjectPermissionLevel } from '@tslen-workhub/shared';

/**
 * What a task-project create/update is allowed to persist. Everything not
 * listed here (tasks, companyId, id, timestamps, nested relation objects
 * such as `project`/`user`/`phase`/`tasks`) is dropped, so the cascaded
 * save can only touch this project's own rows, whatever TypeORM does with
 * related ids.
 */
export interface SanitizedPermission {
    id?: number;
    projectId?: number;
    userId: number;
    permission?: ProjectPermissionLevel | null;
}

export interface SanitizedRelation {
    id?: number;
    projectId?: number;
    phaseId?: number;
    orderId?: number | null;
}

export interface SanitizedPhase {
    id?: number;
    name?: string | null;
    isMuted?: boolean;
}

export interface SanitizedTaskProjectWrite {
    name?: string | null;
    logo?: string | null;
    description?: string | null;
    slackChannel?: string | null;
    isPrivate?: number | null;
    taskProjectPermissions?: SanitizedPermission[];
    projectPhasesRelations?: SanitizedRelation[];
    phases?: SanitizedPhase[];
}

/** DB facts the sanitizer checks against; loaded by the service right before calling it. */
export interface TaskProjectWriteContext {
    /** The project being updated; null on create. */
    projectId: number | null;
    /** Referenced permission userIds that are users of the project's company. */
    companyUserIds: ReadonlySet<number>;
    /** Ids of this project's permission rows. */
    ownPermissionIds: ReadonlySet<number>;
    /** This project's relation rows: relation id → phaseId. */
    ownRelationPhaseIds: ReadonlyMap<number, number | null>;
    /** Phases linked to this project via projectPhasesRelation. */
    linkedPhaseIds: ReadonlySet<number>;
    /**
     * The caller's effective level on the project (update only). Anything
     * but 'admin' - including a missing level - is restricted to reordering
     * the existing phase relations.
     */
    callerLevel?: ProjectPermissionLevel | null;
    /** Stored scalar fields of the project, to tell a real change from an unchanged resend. */
    storedProject?: Readonly<Record<string, unknown>>;
    /** Stored permission rows: id → {userId, permission}. */
    storedPermissions?: ReadonlyMap<number, { userId: number; permission: ProjectPermissionLevel | null }>;
    /** Stored phases of the project: id → {name, isMuted}. */
    storedPhases?: ReadonlyMap<number, { name: string | null; isMuted: boolean }>;
}

export type TaskProjectWriteMode = 'create' | 'update';

const SCALAR_FIELDS = ['name', 'logo', 'description', 'slackChannel', 'isPrivate'] as const;
const PERMISSION_LEVELS: ReadonlyArray<ProjectPermissionLevel> = ['read', 'write', 'admin'];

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

/** An entry's id pointing at an existing row; undefined for a new row. A malformed id is a 403. */
function existingId (entry: Entry): number | undefined {
    if (entry.id === undefined || entry.id === null) {
        return undefined;
    }
    const id = toPositiveInt(entry.id);
    if (id === null) {
        throw new ForbiddenException();
    }
    return id;
}

function sanitizePermission (entry: Entry, mode: TaskProjectWriteMode, ctx: TaskProjectWriteContext): SanitizedPermission {
    const userId = toPositiveInt(entry.userId);
    if (userId === null) {
        throw new BadRequestException('taskProjectPermissions[].userId must be a positive integer');
    }
    if (!ctx.companyUserIds.has(userId)) {
        throw new ForbiddenException();
    }
    const out: SanitizedPermission = { userId };
    if (mode === 'update') {
        const id = existingId(entry);
        if (id !== undefined) {
            if (!ctx.ownPermissionIds.has(id)) {
                throw new ForbiddenException();
            }
            out.id = id;
        }
        out.projectId = ctx.projectId;
    }
    if (entry.permission !== undefined) {
        if (entry.permission !== null && !PERMISSION_LEVELS.includes(entry.permission as ProjectPermissionLevel)) {
            throw new BadRequestException('taskProjectPermissions[].permission must be read, write, admin or null');
        }
        out.permission = entry.permission as ProjectPermissionLevel | null;
    }
    return out;
}

function sanitizeOrderId (entry: Entry, out: SanitizedRelation): void {
    if (entry.orderId === undefined) {
        return;
    }
    if (entry.orderId !== null && !Number.isInteger(Number(entry.orderId))) {
        throw new BadRequestException('projectPhasesRelations[].orderId must be an integer');
    }
    out.orderId = entry.orderId === null ? null : Number(entry.orderId);
}

function sanitizeRelation (entry: Entry, mode: TaskProjectWriteMode, ctx: TaskProjectWriteContext): SanitizedRelation {
    const hasPhaseId = entry.phaseId !== undefined && entry.phaseId !== null;
    const phaseId = hasPhaseId ? toPositiveInt(entry.phaseId) : null;
    if (hasPhaseId && phaseId === null) {
        throw new BadRequestException('projectPhasesRelations[].phaseId must be a positive integer');
    }
    const out: SanitizedRelation = {};

    if (mode === 'create') {
        // A brand-new project has no phases of its own yet; linking an
        // existing phase would attach someone else's phase.
        if (hasPhaseId) {
            throw new ForbiddenException();
        }
        sanitizeOrderId(entry, out);
        return out;
    }

    const id = existingId(entry);
    if (id !== undefined) {
        if (!ctx.ownRelationPhaseIds.has(id)) {
            throw new ForbiddenException();
        }
        const storedPhaseId = ctx.ownRelationPhaseIds.get(id);
        if (hasPhaseId && phaseId !== storedPhaseId) {
            throw new ForbiddenException();
        }
        out.id = id;
        if (storedPhaseId !== null && storedPhaseId !== undefined) {
            out.phaseId = storedPhaseId;
        }
    } else {
        if (!hasPhaseId) {
            throw new BadRequestException('a new projectPhasesRelations entry needs a phaseId');
        }
        if (!ctx.linkedPhaseIds.has(phaseId)) {
            throw new ForbiddenException();
        }
        out.phaseId = phaseId;
    }
    out.projectId = ctx.projectId;
    sanitizeOrderId(entry, out);
    return out;
}

function sanitizePhase (entry: Entry, mode: TaskProjectWriteMode, ctx: TaskProjectWriteContext): SanitizedPhase {
    const out: SanitizedPhase = {};
    if (mode === 'update') {
        const id = existingId(entry);
        if (id !== undefined) {
            if (!ctx.linkedPhaseIds.has(id)) {
                throw new ForbiddenException();
            }
            out.id = id;
        }
    }
    if (entry.name !== undefined) {
        if (entry.name !== null && typeof entry.name !== 'string') {
            throw new BadRequestException('phases[].name must be a string');
        }
        out.name = entry.name as string | null;
    }
    if (entry.isMuted !== undefined) {
        if (typeof entry.isMuted !== 'boolean') {
            throw new BadRequestException('phases[].isMuted must be a boolean');
        }
        out.isMuted = entry.isMuted;
    }
    return out;
}

/** Equal for our purposes: null/undefined alike, booleans as 0/1, otherwise by string. */
function sameValue (a: unknown, b: unknown): boolean {
    const norm = (v: unknown) => (v === undefined || v === null ? null : typeof v === 'boolean' ? String(Number(v)) : String(v));
    return norm(a) === norm(b);
}

function sameIdSet (ids: Iterable<number | undefined>, expected: Iterable<number>): boolean {
    const got = [...ids];
    const want = new Set(expected);
    return got.length === want.size && got.every((id) => id !== undefined && want.has(id)) && new Set(got).size === want.size;
}

/**
 * A non-admin member (write level) may only reorder the existing phase
 * relations. The frontend resends the whole project, so only a value that
 * differs from the stored one counts as a change; any change outside the
 * relations' orderId is a 403 and nothing is saved.
 */
function restrictToReorder (clean: SanitizedTaskProjectWrite, ctx: TaskProjectWriteContext): SanitizedTaskProjectWrite {
    const stored = ctx.storedProject ?? {};
    for (const field of SCALAR_FIELDS) {
        if (clean[field] !== undefined && !sameValue(clean[field], stored[field])) {
            throw new ForbiddenException();
        }
    }
    if (clean.taskProjectPermissions) {
        const storedPermissions = ctx.storedPermissions ?? new Map();
        if (!sameIdSet(clean.taskProjectPermissions.map((p) => p.id), storedPermissions.keys())) {
            throw new ForbiddenException();
        }
        for (const entry of clean.taskProjectPermissions) {
            const row = storedPermissions.get(entry.id as number);
            if (!row || entry.userId !== row.userId
                || (entry.permission !== undefined && !sameValue(entry.permission, row.permission))) {
                throw new ForbiddenException();
            }
        }
    }
    if (clean.phases) {
        const storedPhases = ctx.storedPhases ?? new Map();
        for (const entry of clean.phases) {
            const row = entry.id === undefined ? undefined : storedPhases.get(entry.id);
            if (!row
                || (entry.name !== undefined && !sameValue(entry.name, row.name))
                || (entry.isMuted !== undefined && entry.isMuted !== Boolean(row.isMuted))) {
                throw new ForbiddenException();
            }
        }
    }
    const relations = clean.projectPhasesRelations;
    if (relations) {
        if (!sameIdSet(relations.map((r) => r.id), ctx.ownRelationPhaseIds.keys())) {
            throw new ForbiddenException();
        }
        return { projectPhasesRelations: relations };
    }
    return {};
}

/**
 * Reduce a task-project create/update body to the allowlisted shape,
 * throwing 403 for any reference to rows/users outside this project or
 * its company and 400 for malformed input. Pure: all DB facts come in
 * through `ctx`.
 */
export function sanitizeTaskProjectWrite (
    body: unknown,
    mode: TaskProjectWriteMode,
    ctx: TaskProjectWriteContext,
): SanitizedTaskProjectWrite {
    if (!isObject(body)) {
        throw new BadRequestException('body must be an object');
    }
    const out: SanitizedTaskProjectWrite = {};
    for (const field of SCALAR_FIELDS) {
        if (body[field] !== undefined) {
            (out as Record<string, unknown>)[field] = body[field];
        }
    }
    const permissions = entries(body, 'taskProjectPermissions');
    if (permissions) {
        out.taskProjectPermissions = permissions.map((entry) => sanitizePermission(entry, mode, ctx));
    }
    const relations = entries(body, 'projectPhasesRelations');
    if (relations) {
        out.projectPhasesRelations = relations.map((entry) => sanitizeRelation(entry, mode, ctx));
    }
    const phases = entries(body, 'phases');
    if (phases) {
        out.phases = phases.map((entry) => sanitizePhase(entry, mode, ctx));
    }
    if (mode === 'update' && ctx.callerLevel !== 'admin') {
        return restrictToReorder(out, ctx);
    }
    return out;
}

/** Distinct valid permission userIds in a body, for loading `companyUserIds`. */
export function referencedUserIds (body: unknown): number[] {
    if (!isObject(body) || !Array.isArray(body.taskProjectPermissions)) {
        return [];
    }
    const ids = new Set<number>();
    for (const entry of body.taskProjectPermissions) {
        const id = isObject(entry) ? toPositiveInt(entry.userId) : null;
        if (id !== null) {
            ids.add(id);
        }
    }
    return [...ids];
}
