import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ProjectPermissionLevel } from '@tslen-workhub/shared';
import { meetsLevel } from '../task-project/project-access';

/**
 * What a task-phase create/update is allowed to persist. Everything not
 * listed here (id, tasks, orderInPhases, taskProject, taskProjectId,
 * timestamps, nested `project`/`phase` objects on relations) is dropped,
 * so the cascaded save can only touch this phase's own rows.
 */
export interface SanitizedPhaseRelation {
    id?: number;
    projectId: number;
    phaseId?: number;
    orderId?: number | null;
}

export interface SanitizedTaskPhaseWrite {
    name?: string | null;
    isMuted?: boolean;
    projectPhasesRelations?: SanitizedPhaseRelation[];
}

export interface PhaseProjectFacts {
    companyId: number | null;
    /** The caller's effective level on the project (superadmin already as that company's admin). */
    level: ProjectPermissionLevel | null;
}

/** DB facts the sanitizer checks against; loaded by the service right before calling it. */
export interface TaskPhaseWriteContext {
    /** The phase being updated; null on create. */
    phaseId: number | null;
    /** The phase's company (from its linked projects); null on create. */
    companyId: number | null;
    /** Ids of this phase's projectPhasesRelation rows. */
    ownRelationIds: ReadonlySet<number>;
    /** Referenced projects; a project missing here is unknown. */
    projects: ReadonlyMap<number, PhaseProjectFacts>;
}

export type TaskPhaseWriteMode = 'create' | 'update';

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

function sanitizeRelation (
    entry: Entry,
    mode: TaskPhaseWriteMode,
    ctx: TaskPhaseWriteContext,
    companies: Set<number | null>,
): SanitizedPhaseRelation {
    const projectId = toPositiveInt(entry.projectId);
    if (projectId === null) {
        throw new BadRequestException('projectPhasesRelations[].projectId must be a positive integer');
    }
    const project = ctx.projects.get(projectId);
    if (!project || !meetsLevel(project.level, 'write') || project.companyId === null) {
        throw new ForbiddenException();
    }
    if (mode === 'update' && project.companyId !== ctx.companyId) {
        throw new ForbiddenException();
    }
    companies.add(project.companyId);

    const out: SanitizedPhaseRelation = { projectId };
    const hasPhaseId = entry.phaseId !== undefined && entry.phaseId !== null;
    if (mode === 'create') {
        // TypeORM sets phaseId from the new phase; any value here points elsewhere.
        if (hasPhaseId) {
            throw new ForbiddenException();
        }
    } else {
        if (entry.id !== undefined && entry.id !== null) {
            const id = toPositiveInt(entry.id);
            if (id === null || !ctx.ownRelationIds.has(id)) {
                throw new ForbiddenException();
            }
            out.id = id;
        }
        if (hasPhaseId && toPositiveInt(entry.phaseId) !== ctx.phaseId) {
            throw new ForbiddenException();
        }
        out.phaseId = ctx.phaseId;
    }

    if (entry.orderId !== undefined) {
        if (entry.orderId !== null && !Number.isInteger(Number(entry.orderId))) {
            throw new BadRequestException('projectPhasesRelations[].orderId must be an integer');
        }
        out.orderId = entry.orderId === null ? null : Number(entry.orderId);
    }
    return out;
}

/**
 * Reduce a task-phase create/update body to the allowlisted shape,
 * throwing 403 for a project the caller cannot write, a project outside
 * the phase's company, or a relation row of another phase, and 400 for
 * malformed input. Pure: all DB facts come in through `ctx`.
 */
export function sanitizeTaskPhaseWrite (
    body: unknown,
    mode: TaskPhaseWriteMode,
    ctx: TaskPhaseWriteContext,
): SanitizedTaskPhaseWrite {
    if (!isObject(body)) {
        throw new BadRequestException('body must be an object');
    }
    const out: SanitizedTaskPhaseWrite = {};
    if (body.name !== undefined) {
        if (body.name !== null && typeof body.name !== 'string') {
            throw new BadRequestException('name must be a string');
        }
        out.name = body.name as string | null;
    }
    if (body.isMuted !== undefined) {
        if (typeof body.isMuted !== 'boolean') {
            throw new BadRequestException('isMuted must be a boolean');
        }
        out.isMuted = body.isMuted;
    }

    const raw = body.projectPhasesRelations;
    if (raw === undefined || raw === null) {
        // A phase must belong to at least one project.
        if (mode === 'create') {
            throw new ForbiddenException();
        }
        return out;
    }
    if (!Array.isArray(raw) || !raw.every(isObject)) {
        throw new BadRequestException('projectPhasesRelations must be an array of objects');
    }
    if (raw.length === 0) {
        if (mode === 'create') {
            throw new ForbiddenException();
        }
        // The cascade would orphan-delete every link and leave the phase unreachable.
        throw new BadRequestException('projectPhasesRelations must not be empty');
    }
    const companies = new Set<number | null>();
    out.projectPhasesRelations = raw.map((entry) => sanitizeRelation(entry, mode, ctx, companies));
    if (companies.size !== 1) {
        throw new ForbiddenException();
    }
    return out;
}

/** Distinct valid relation projectIds in a body, for loading `projects`. */
export function referencedProjectIds (body: unknown): number[] {
    if (!isObject(body) || !Array.isArray(body.projectPhasesRelations)) {
        return [];
    }
    const ids = new Set<number>();
    for (const entry of body.projectPhasesRelations) {
        const id = isObject(entry) ? toPositiveInt(entry.projectId) : null;
        if (id !== null) {
            ids.add(id);
        }
    }
    return [...ids];
}
