export interface SanitizedCompanyDaysOffRuleUpdate {
    id: number;
    hospital?: number | null;
    timeOff?: number | null;
    vocation?: number | null;
    transfer?: number | null;
    home?: number | null;
    useScheduler?: number | null;
    resetYearly?: number;
}

const RULE_FIELDS = ['hospital', 'timeOff', 'vocation', 'transfer', 'home', 'useScheduler', 'resetYearly'] as const;

/**
 * What PATCH /company-days-off-rules/:id may persist: the rule's scalar
 * columns only. companyId and the nested company are never accepted, so a
 * row cannot be re-parented; the URL id is applied last so a body id never
 * re-targets.
 */
export function sanitizeCompanyDaysOffRuleUpdate (body: unknown, id: number): SanitizedCompanyDaysOffRuleUpdate {
    const source = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
    const out: Record<string, unknown> = {};
    for (const field of RULE_FIELDS) {
        if (source[field] !== undefined) {
            out[field] = source[field];
        }
    }
    out.id = id;
    return out as unknown as SanitizedCompanyDaysOffRuleUpdate;
}
