/** Tables a user row can reference whose rows carry their own "companyId". */
export type CompanyScopedTable = 'users' | 'jobPosition' | 'usersGroup' | 'taskProject';

export interface UserRelationRefs {
    users: number[];
    jobPositions: number[];
    groups: number[];
    projects: number[];
}

/**
 * Every id a user create/update body points at in another Company-owned
 * table (chief, mentor, chief relations, job position, groups, project
 * memberships). Each must belong to the user's own Company; the caller
 * checks that. Empty values are skipped; anything else that isn't an
 * integer comes back as NaN so the check rejects it.
 */
export function collectUserRelationRefs (body: Record<string, unknown>): UserRelationRefs {
    const users = new Set<number>();
    const jobPositions = new Set<number>();
    const groups = new Set<number>();
    const projects = new Set<number>();

    add(users, body.chiefId);
    add(users, body.mentorId);
    for (const row of rows(body.userChiefRelations).concat(rows(body.userChiefRelationsByChief))) {
        add(users, row.userId);
        add(users, row.chiefId);
        add(users, idOf(row.user));
        add(users, idOf(row.chief));
    }
    add(jobPositions, body.jobPosition);
    // A ManyToOne, so normally a single object; an array is accepted too.
    for (const row of rows(body.jobPositionDetails)) {
        add(jobPositions, row.id);
    }
    for (const row of rows(body.userRelationToGroups)) {
        add(users, row.userId);
        add(groups, row.groupId);
        add(users, idOf(row.user));
        add(groups, idOf(row.group));
    }
    for (const row of rows(body.taskProjectPermissions)) {
        add(users, row.userId);
        add(projects, row.projectId);
        add(users, idOf(row.user));
        add(projects, idOf(row.project));
    }

    return {
        users: sorted(users),
        jobPositions: sorted(jobPositions),
        groups: sorted(groups),
        projects: sorted(projects),
    };
}

/**
 * The rows a user body cascades into tables keyed by "userId": a row sent
 * with an id is updated in place, so that id must already be one of the
 * edited user's own rows. Otherwise the save would take the row over from
 * whoever owns it, in any Company.
 */
export type UserOwnedTable = 'userChiefRelation' | 'userRelationToGroup' | 'daysOff' | 'userGooglePermission' | 'userProbation';

const OWNED_ROWS: [UserOwnedTable, string][] = [
    ['userChiefRelation', 'userChiefRelations'],
    ['userRelationToGroup', 'userRelationToGroups'],
    ['daysOff', 'daysOff'],
    ['userGooglePermission', 'googlePermissions'],
    ['userProbation', 'userProbation'],
];

export function collectOwnedRowIds (body: Record<string, unknown>): Record<UserOwnedTable, number[]> {
    const result = {} as Record<UserOwnedTable, number[]>;
    for (const [table, field] of OWNED_ROWS) {
        const ids = new Set<number>();
        for (const row of rows(body[field])) {
            add(ids, row.id);
        }
        result[table] = sorted(ids);
    }
    return result;
}

/** Array rows, or a single relation object as a one-row list. */
function rows (value: unknown): Record<string, unknown>[] {
    const list = Array.isArray(value) ? value : [value];
    return list.filter((row): row is Record<string, unknown> => !!row && typeof row === 'object');
}

function idOf (value: unknown): unknown {
    return value && typeof value === 'object' ? (value as Record<string, unknown>).id : undefined;
}

function add (set: Set<number>, value: unknown): void {
    if (value === null || value === undefined || value === '') {
        return;
    }
    const id = Number(value);
    set.add(Number.isInteger(id) ? id : NaN);
}

function sorted (set: Set<number>): number[] {
    return [...set].sort((a, b) => a - b);
}
