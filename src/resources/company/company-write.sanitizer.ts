import { ForbiddenException } from '@nestjs/common';

/** Ids of the child rows that already belong to the company being edited. */
export interface OwnedChildIds {
    ruleIds: ReadonlySet<number>;
    schedulerIds: ReadonlySet<number>;
}

export interface SanitizedCompanyUpdate {
    id: number;
    name?: string | null;
    country?: string | null;
    companyDaysOffRules?: Record<string, unknown>[];
    daysOffSchedulers?: Record<string, unknown>[];
}

const COMPANY_FIELDS = ['name', 'country'] as const;
const RULE_FIELDS = ['hospital', 'timeOff', 'vocation', 'transfer', 'home', 'useScheduler', 'resetYearly'] as const;
const SCHEDULER_FIELDS = ['requestType', 'timeCoefficient', 'repeatBy'] as const;

function asRecord (value: unknown): Record<string, unknown> {
    return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
}

function pick (source: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const field of fields) {
        if (source[field] !== undefined) {
            out[field] = source[field];
        }
    }
    return out;
}

function sanitizeChildren (
    value: unknown,
    fields: readonly string[],
    companyId: number,
    ownedIds: ReadonlySet<number>,
    label: string
): Record<string, unknown>[] | undefined {
    if (!Array.isArray(value)) {
        return undefined;
    }
    return value.map((entry) => {
        const source = asRecord(entry);
        const out: Record<string, unknown> = pick(source, fields);
        if (source.id !== undefined && source.id !== null) {
            if (typeof source.id !== 'number' || !ownedIds.has(source.id)) {
                throw new ForbiddenException(`${label} ${String(source.id)} does not belong to this company`);
            }
            out.id = source.id;
        }
        out.companyId = companyId;
        return out;
    });
}

/**
 * What PATCH /company/:id may persist. The company cascades its rule and
 * scheduler rows, so a raw body could re-parent another company's rows or
 * replace relations wholesale; keep only scalar columns, force companyId to
 * the URL id, and require any child id to already belong to this company.
 * The URL id is applied last so a body id never re-targets.
 */
export function sanitizeCompanyUpdate (body: unknown, companyId: number, owned: OwnedChildIds): SanitizedCompanyUpdate {
    const source = asRecord(body);
    const out: Record<string, unknown> = pick(source, COMPANY_FIELDS);
    const rules = sanitizeChildren(source.companyDaysOffRules, RULE_FIELDS, companyId, owned.ruleIds, 'companyDaysOffRules');
    const schedulers = sanitizeChildren(source.daysOffSchedulers, SCHEDULER_FIELDS, companyId, owned.schedulerIds, 'daysOffSchedulers');
    if (rules) {
        out.companyDaysOffRules = rules;
    }
    if (schedulers) {
        out.daysOffSchedulers = schedulers;
    }
    out.id = companyId;
    return out as unknown as SanitizedCompanyUpdate;
}
