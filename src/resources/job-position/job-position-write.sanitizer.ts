/**
 * What a job position create may persist: the title, and the caller's own
 * company. The body's id, companyId and nested users are dropped, so a
 * client can neither re-target a row nor file a position under another company.
 */
export function sanitizeJobPositionCreate (
    body: unknown,
    caller: { companyId: number | null },
): { title?: string; companyId: number | null } {
    const title = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).title : undefined;
    return {
        ...(typeof title === 'string' ? { title } : {}),
        companyId: caller.companyId,
    };
}
