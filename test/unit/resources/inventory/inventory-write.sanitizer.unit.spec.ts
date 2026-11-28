import { ForbiddenException } from '@nestjs/common';
import {
    InventoryWriteContext,
    referencedUserIds,
    sanitizeInventoryWrite,
} from '../../../../src/resources/inventory/inventory-write.sanitizer';

/** Item 5 of company 4: users 7, 8 belong to the company; history rows 10, 11 belong to the item. */
function ctx (overrides: Partial<InventoryWriteContext> = {}): InventoryWriteContext {
    return {
        inventoryId: 5,
        companyUserIds: new Set([7, 8]),
        ownHistoryUsers: new Map([[10, 7], [11, 8]]),
        ...overrides,
    };
}

describe('sanitizeInventoryWrite', () => {
    it('keeps only the scalar columns and drops id, companyId and nested relations', () => {
        const clean = sanitizeInventoryWrite({
            id: 99, companyId: 99, user: { id: 1, companyId: 99 },
            name: 'Laptop', userId: 7, description: 'd', serialNumber: 's', category: 'c',
            location: 'l', department: 'dep', subDivision: 'sub', price: '1', warrantyDate: '2030-01-01', code: 'x',
            extra: 'nope',
        }, ctx());
        expect(clean).toEqual({
            name: 'Laptop', userId: 7, description: 'd', serialNumber: 's', category: 'c',
            location: 'l', department: 'dep', subDivision: 'sub', price: '1', warrantyDate: '2030-01-01', code: 'x',
        });
    });

    it('does not invent fields that were not sent (partial update)', () => {
        expect(sanitizeInventoryWrite({ name: 'n' }, ctx())).toEqual({ name: 'n' });
    });

    it('allows an unassigned holder (null userId)', () => {
        expect(sanitizeInventoryWrite({ name: 'n', userId: null }, ctx())).toEqual({ name: 'n', userId: null });
    });

    it('rejects a holder outside the item company with 403', () => {
        expect(() => sanitizeInventoryWrite({ name: 'n', userId: 999 }, ctx())).toThrow(ForbiddenException);
    });

    it('keeps history rows of this item, forcing the inventory id and dropping nested user', () => {
        const clean = sanitizeInventoryWrite({
            inventoryByUserHistory: [
                { id: 10, inventoryId: 77, userId: 7, startDate: '2026-01-01', endDate: '2026-02-01', user: { id: 7 } },
                { userId: 8, startDate: '2026-02-01', endDate: null },
            ],
        }, ctx());
        expect(clean.inventoryByUserHistory).toEqual([
            { id: 10, inventoryId: 5, userId: 7, startDate: '2026-01-01', endDate: '2026-02-01' },
            { inventoryId: 5, userId: 8, startDate: '2026-02-01', endDate: null },
        ]);
    });

    it('rejects a history row id that belongs to another item with 403', () => {
        expect(() => sanitizeInventoryWrite({
            inventoryByUserHistory: [{ id: 500, userId: 7, startDate: '2026-01-01' }],
        }, ctx())).toThrow(ForbiddenException);
    });

    it('rejects a history row for a user outside the company with 403', () => {
        expect(() => sanitizeInventoryWrite({
            inventoryByUserHistory: [{ userId: 999, startDate: '2026-01-01' }],
        }, ctx())).toThrow(ForbiddenException);
    });

    it('on create (no inventory id) history rows get no inventoryId and no existing ids', () => {
        const create = ctx({ inventoryId: null, ownHistoryUsers: new Map() });
        expect(sanitizeInventoryWrite({
            inventoryByUserHistory: [{ userId: 7, startDate: '2026-01-01', endDate: null }],
        }, create).inventoryByUserHistory).toEqual([{ userId: 7, startDate: '2026-01-01', endDate: null }]);
        expect(() => sanitizeInventoryWrite({
            inventoryByUserHistory: [{ id: 10, userId: 7, startDate: '2026-01-01' }],
        }, create)).toThrow(ForbiddenException);
    });

    it('ignores a non-array history value', () => {
        expect(sanitizeInventoryWrite({ name: 'n', inventoryByUserHistory: 'x' }, ctx())).toEqual({ name: 'n' });
    });
});

describe('sanitizeInventoryWrite on update keeps what already exists', () => {
    // User 50 is inactive now: not in companyUserIds. Item's holder is 50; history row 10 is theirs.
    const update = () => ctx({ currentHolderId: 50, ownHistoryUsers: new Map([[10, 50], [11, 8]]) });

    it('allows an unchanged inactive holder alongside a field change', () => {
        expect(sanitizeInventoryWrite({ name: 'n', userId: 50 }, update())).toEqual({ name: 'n', userId: 50 });
    });

    it('rejects changing the holder to an inactive/other-company user', () => {
        expect(() => sanitizeInventoryWrite({ userId: 51 }, update())).toThrow(ForbiddenException);
    });

    it('allows re-sending an existing history row of a now-inactive user', () => {
        const clean = sanitizeInventoryWrite({
            name: 'n',
            inventoryByUserHistory: [{ id: 10, userId: 50, startDate: '2026-01-01', endDate: '2026-02-01' }],
        }, update());
        expect(clean.inventoryByUserHistory).toEqual([
            { id: 10, inventoryId: 5, userId: 50, startDate: '2026-01-01', endDate: '2026-02-01' },
        ]);
    });

    it('rejects a NEW history row for an inactive/other-company user', () => {
        expect(() => sanitizeInventoryWrite({
            inventoryByUserHistory: [{ id: 10, userId: 50 }, { userId: 51, startDate: '2026-03-01' }],
        }, update())).toThrow(ForbiddenException);
    });

    it('rejects re-pointing an own history row to a user of another company', () => {
        expect(() => sanitizeInventoryWrite({
            inventoryByUserHistory: [{ id: 10, userId: 999, startDate: '2026-01-01' }],
        }, update())).toThrow(ForbiddenException);
    });

    it('rejects re-pointing an own history row to an inactive same-company user', () => {
        expect(() => sanitizeInventoryWrite({
            inventoryByUserHistory: [{ id: 11, userId: 51, startDate: '2026-01-01' }],
        }, update())).toThrow(ForbiddenException);
    });

    it('allows re-pointing an own history row to an active company user', () => {
        expect(sanitizeInventoryWrite({
            inventoryByUserHistory: [{ id: 10, userId: 7 }],
        }, update()).inventoryByUserHistory).toEqual([{ id: 10, inventoryId: 5, userId: 7 }]);
    });

    it('still rejects a foreign history id', () => {
        expect(() => sanitizeInventoryWrite({
            inventoryByUserHistory: [{ id: 500, userId: 7 }],
        }, update())).toThrow(ForbiddenException);
    });

    it('on create the holder is always fully checked', () => {
        expect(() => sanitizeInventoryWrite({ userId: 50 }, ctx({ inventoryId: null, currentHolderId: 50 }))).toThrow(ForbiddenException);
        expect(() => sanitizeInventoryWrite({ userId: 50 }, ctx({ inventoryId: null }))).toThrow(ForbiddenException);
    });
});

describe('referencedUserIds', () => {
    it('collects the holder and every history user, deduplicated', () => {
        expect(referencedUserIds({
            userId: 7,
            inventoryByUserHistory: [{ userId: 7 }, { userId: 8 }, { nope: 1 }],
        }).sort()).toEqual([7, 8]);
    });

    it('is empty for a non-object body', () => {
        expect(referencedUserIds(null)).toEqual([]);
    });
});
