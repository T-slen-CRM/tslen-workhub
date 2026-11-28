import { ForbiddenException } from '@nestjs/common';

/**
 * What an inventory create/update may persist. Everything else in the body
 * (id, companyId, the nested `user`, history rows' nested `user`, unknown
 * keys) is dropped, so the cascaded save can only touch this item's own
 * history rows, whatever TypeORM does with related ids.
 */
export interface SanitizedHistoryRow {
    id?: number;
    inventoryId?: number;
    userId: number;
    startDate?: unknown;
    endDate?: unknown;
}

export interface SanitizedInventoryWrite {
    name?: string;
    userId?: number | null;
    description?: string | null;
    serialNumber?: string | null;
    category?: string | null;
    location?: string | null;
    department?: string | null;
    subDivision?: string | null;
    price?: string | null;
    warrantyDate?: string | null;
    code?: string | null;
    inventoryByUserHistory?: SanitizedHistoryRow[];
}

/** DB facts the sanitizer checks against; loaded right before calling it. */
export interface InventoryWriteContext {
    /** The item being updated; null on create. */
    inventoryId: number | null;
    /** Referenced userIds that are active users of the item's company. */
    companyUserIds: ReadonlySet<number>;
    /** The item's stored holder (update only); keeping it unchanged needs no active check. */
    currentHolderId?: number | null;
    /** This item's history rows: id -> stored userId. Re-sending a row with its stored user needs no active check. */
    ownHistoryUsers: ReadonlyMap<number, number>;
}

const SCALAR_FIELDS = [
    'name', 'userId', 'description', 'serialNumber', 'category', 'location',
    'department', 'subDivision', 'price', 'warrantyDate', 'code',
] as const;

function isObject (value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

/** The holder and every history row's user, deduplicated. */
export function referencedUserIds (body: unknown): number[] {
    if (!isObject(body)) {
        return [];
    }
    const ids = new Set<number>();
    if (typeof body.userId === 'number') {
        ids.add(body.userId);
    }
    if (Array.isArray(body.inventoryByUserHistory)) {
        for (const row of body.inventoryByUserHistory) {
            if (isObject(row) && typeof row.userId === 'number') {
                ids.add(row.userId);
            }
        }
    }
    return [...ids];
}

export function sanitizeInventoryWrite (body: unknown, ctx: InventoryWriteContext): SanitizedInventoryWrite {
    const out: Record<string, unknown> = {};
    if (!isObject(body)) {
        return out as SanitizedInventoryWrite;
    }
    for (const field of SCALAR_FIELDS) {
        if (body[field] !== undefined) {
            out[field] = body[field];
        }
    }
    const keepsHolder = ctx.inventoryId !== null && out.userId === ctx.currentHolderId;
    if (typeof out.userId === 'number' && !keepsHolder && !ctx.companyUserIds.has(out.userId)) {
        throw new ForbiddenException('The holder must be an active user of the same company');
    }
    if (Array.isArray(body.inventoryByUserHistory)) {
        out.inventoryByUserHistory = body.inventoryByUserHistory.filter(isObject).map((row) => {
            const hasId = row.id !== undefined && row.id !== null;
            if (hasId && (typeof row.id !== 'number' || !ctx.ownHistoryUsers.has(row.id))) {
                throw new ForbiddenException('History row does not belong to this item');
            }
            // A row only passes unchecked when it keeps its stored user; any other user must be an active company user.
            const unchanged = hasId && ctx.ownHistoryUsers.get(row.id as number) === row.userId;
            if (typeof row.userId !== 'number' || (!unchanged && !ctx.companyUserIds.has(row.userId))) {
                throw new ForbiddenException('A history user must be an active user of the same company');
            }
            const clean: SanitizedHistoryRow = { userId: row.userId };
            if (hasId) {
                clean.id = row.id as number;
            }
            if (ctx.inventoryId !== null) {
                clean.inventoryId = ctx.inventoryId;
            }
            if (row.startDate !== undefined) {
                clean.startDate = row.startDate;
            }
            if (row.endDate !== undefined) {
                clean.endDate = row.endDate;
            }
            return clean;
        });
    }
    return out as SanitizedInventoryWrite;
}
