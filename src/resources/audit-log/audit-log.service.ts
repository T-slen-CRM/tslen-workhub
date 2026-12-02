import { Injectable } from '@nestjs/common';
import { AuditLogRepository, ProjectActivityScope } from './audit-log.repository';
import { AuditLog } from './entities/audit-log.entity';
import { AuditEntityChange, AuditFieldChange } from '../../common/audit-context.storage';
import { UsersRepository } from '../users/users.repository';
import { Users } from '../users/entities/users.entity';

const MAX_AGE_DAYS = 30;
const MAX_ROWS = 1000;
const ACTIVITY_MAX_ROWS = 200;
const DAY_MS = 86_400_000;
// Same rule as the audit log's capture (audit-log-diff.util.ts), applied
// again on the way out in case an older row slipped one through.
const SENSITIVE_FIELD_PATTERN = /password|token|secret|apikey/i;

type HistoryUser = { id: number; firstName: string; lastName: string } | null;
type HistoryAgent = { id: number; name: string } | null;

export interface IProjectActivityEntry {
    id: string;
    createdAt: Date;
    entityName: string;
    entityId: number | string;
    /** The task the change belongs to (a task or a comment on it); null for a phase change. */
    taskId: number | null;
    action: 'insert' | 'update' | 'delete';
    fields: AuditFieldChange[];
    user: HistoryUser;
    agent: HistoryAgent;
}

export interface ITaskHistoryEntry {
    id: string;
    createdAt: Date;
    action: 'insert' | 'update' | 'delete';
    field: string;
    from: unknown;
    fromLabel: string | null;
    to: unknown;
    toLabel: string | null;
    user: { id: number; firstName: string; lastName: string } | null;
    /** The API token the change was made through, for "<name> (for <user>)"; null for the user's own change. */
    agent: { id: number; name: string } | null;
}

@Injectable()
export class AuditLogService {
    constructor (
        private readonly auditLogRepository: AuditLogRepository,
        private readonly usersRepository: UsersRepository,
    ) {}

    findRecent (
        filters: { userIds?: number[]; resourceTypes?: string[] } = {},
        companyId: number | null | 'all',
    ): Promise<AuditLog[]> {
        return this.auditLogRepository.findRecent(MAX_AGE_DAYS, MAX_ROWS, filters, companyId);
    }

    async findTaskHistory (taskId: number): Promise<ITaskHistoryEntry[]> {
        const rows = await this.auditLogRepository.findEntityChanges('Tasks', taskId);
        const userCache = new Map<number, Users | null>();
        const tokenIds = [...new Set(rows.map((row) => row.apiTokenId).filter((id): id is number => id != null))];
        const tokenNames = tokenIds.length > 0 ? await this.auditLogRepository.findApiTokenNames(tokenIds) : new Map<number, string>();
        const entries: ITaskHistoryEntry[] = [];
        for (const row of rows) {
            const taskChange = (row.changes as AuditEntityChange[] | null)
                ?.find((c) => c.entityName === 'Tasks' && String(c.entityId) === String(taskId));
            if (!taskChange) {
                continue;
            }
            let user: ITaskHistoryEntry['user'] = null;
            if (row.userId != null) {
                if (!userCache.has(row.userId)) {
                    userCache.set(row.userId, await this.usersRepository.findOne(row.userId));
                }
                const u = userCache.get(row.userId);
                user = u ? { id: u.id, firstName: u.firstName, lastName: u.lastName } : null;
            }
            const agentName = row.apiTokenId != null ? tokenNames.get(row.apiTokenId) : undefined;
            const agent = agentName !== undefined ? { id: row.apiTokenId, name: agentName } : null;
            for (const field of taskChange.fields) {
                entries.push({
                    id: `${row.id}:${field.field}`,
                    createdAt: row.createdAt,
                    action: taskChange.action,
                    field: field.field,
                    from: field.from ?? null,
                    fromLabel: field.fromLabel ?? null,
                    to: field.to ?? null,
                    toLabel: field.toLabel ?? null,
                    user,
                    agent,
                });
            }
        }
        return entries;
    }

    /**
     * A Project's Activity: changes to its tasks, comments and phases from
     * the audit log, newest first. Only each row's matching changes are
     * returned, never its request body, IP or user agent.
     */
    async findProjectActivity (projectId: number, filters: { since?: Date; taskId?: number }): Promise<IProjectActivityEntry[]> {
        // `since` comes from the client: never further back than the window,
        // so one request can't scan the whole (never purged) audit log.
        const oldest = new Date(Date.now() - MAX_AGE_DAYS * DAY_MS);
        const since = filters.since && filters.since > oldest ? filters.since : oldest;
        const [existing, deletedTaskIds] = await Promise.all([
            this.auditLogRepository.findProjectScope(projectId),
            this.auditLogRepository.findDeletedTaskIds(projectId, since),
        ]);
        const projectScope: ProjectActivityScope = {
            ...existing,
            taskIds: [...new Set([...existing.taskIds, ...deletedTaskIds])],
        };
        const taskOnly = filters.taskId !== undefined;
        // Never let the task filter reach a task outside this Project (one
        // the Caller may not be allowed to see).
        if (taskOnly && !projectScope.taskIds.includes(filters.taskId)) {
            return [];
        }
        // Narrowed in the query itself, so the row limit can't push an older
        // task's changes out of a busy Project's results.
        const scope: ProjectActivityScope = taskOnly
            ? {
                taskIds: [filters.taskId],
                commentTaskIds: new Map([...projectScope.commentTaskIds].filter(([, taskId]) => taskId === filters.taskId)),
                phaseIds: [],
            }
            : projectScope;
        const rows = await this.auditLogRepository.findProjectActivityRows(projectId, scope, since, ACTIVITY_MAX_ROWS, { taskOnly });
        const tokenIds = [...new Set(rows.map((row) => row.apiTokenId).filter((id): id is number => id != null))];
        const tokenNames = tokenIds.length > 0 ? await this.auditLogRepository.findApiTokenNames(tokenIds) : new Map<number, string>();
        const userCache = new Map<number, Users | null>();
        const entries: IProjectActivityEntry[] = [];

        for (const row of rows) {
            const user = await this.loadHistoryUser(row.userId, userCache);
            const agentName = row.apiTokenId != null ? tokenNames.get(row.apiTokenId) : undefined;
            const agent = agentName !== undefined ? { id: row.apiTokenId, name: agentName } : null;
            ((row.changes as AuditEntityChange[] | null) ?? []).forEach((change, index) => {
                const match = matchProjectChange(change, projectId, scope);
                if (!match || (filters.taskId !== undefined && match.taskId !== filters.taskId)) {
                    return;
                }
                entries.push({
                    id: `${row.id}:${index}`,
                    createdAt: row.createdAt,
                    entityName: change.entityName,
                    entityId: change.entityId,
                    taskId: match.taskId,
                    action: change.action,
                    fields: change.fields.filter((field) => !SENSITIVE_FIELD_PATTERN.test(field.field)),
                    user,
                    agent,
                });
            });
        }
        return entries;
    }

    private async loadHistoryUser (userId: number | null, cache: Map<number, Users | null>): Promise<HistoryUser> {
        if (userId == null) {
            return null;
        }
        if (!cache.has(userId)) {
            cache.set(userId, await this.usersRepository.findOne(userId));
        }
        const u = cache.get(userId);
        return u ? { id: u.id, firstName: u.firstName, lastName: u.lastName } : null;
    }
}

function fieldMentions (change: AuditEntityChange, field: string, matches: (value: unknown) => boolean): boolean {
    return change.fields.some((f) => f.field === field && (matches(f.from) || matches(f.to)));
}

/** Whether a change belongs to the Project, and to which of its tasks. */
function matchProjectChange (change: AuditEntityChange, projectId: number, scope: ProjectActivityScope): { taskId: number | null } | null {
    const id = Number(change.entityId);
    const isProject = (value: unknown) => value !== undefined && value !== null && Number(value) === projectId;
    switch (change.entityName) {
    case 'Tasks':
        return scope.taskIds.includes(id) || fieldMentions(change, 'projectId', isProject) ? { taskId: id } : null;
    case 'TaskComment': {
        const known = scope.commentTaskIds.get(id);
        if (known !== undefined) {
            return { taskId: known };
        }
        const taskField = change.fields.find((f) => f.field === 'taskId');
        const taskId = Number(taskField?.to ?? taskField?.from);
        return scope.taskIds.includes(taskId) ? { taskId } : null;
    }
    case 'TaskPhase':
        // A deleted phase is matched by the Projects recorded with its deletion.
        return scope.phaseIds.includes(id) || fieldMentions(change, 'projectId', isProject) ? { taskId: null } : null;
    case 'ProjectPhasesRelation':
        return fieldMentions(change, 'projectId', isProject) ? { taskId: null } : null;
    default:
        return null;
    }
}
