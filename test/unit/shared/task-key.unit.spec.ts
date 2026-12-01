import {
    formatTaskKey,
    isValidProjectKey,
    normalizeProjectKey,
    parseTaskKey,
    suggestProjectKey,
} from '@tslen-workhub/shared';

describe('Project key and Task key helpers', () => {
    describe('isValidProjectKey', () => {
        it.each(['WEB', 'AB', 'ABCDEF'])('accepts %s', (key) => {
            expect(isValidProjectKey(key)).toBe(true);
        });
        it.each(['A', 'ABCDEFG', 'web', 'W3B', 'WE-B', '', 'ÄBC', null, undefined, 42])('rejects %p', (key) => {
            expect(isValidProjectKey(key)).toBe(false);
        });
    });

    describe('normalizeProjectKey', () => {
        it('trims and upper-cases a string', () => {
            expect(normalizeProjectKey('  web ')).toBe('WEB');
        });
        it('returns null for a non-string', () => {
            expect(normalizeProjectKey(5)).toBeNull();
        });
    });

    describe('formatTaskKey', () => {
        it('joins the Project key and the number', () => {
            expect(formatTaskKey('WEB', 42)).toBe('WEB-42');
        });
        it('is null without a key or a number', () => {
            expect(formatTaskKey(null, 42)).toBeNull();
            expect(formatTaskKey('WEB', null)).toBeNull();
        });
    });

    describe('parseTaskKey', () => {
        it('splits a key, ignoring case and surrounding spaces', () => {
            expect(parseTaskKey(' web-42 ')).toEqual({ projectKey: 'WEB', number: 42 });
        });
        it('accepts the largest number a Postgres integer holds', () => {
            expect(parseTaskKey('WEB-2147483647')).toEqual({ projectKey: 'WEB', number: 2147483647 });
        });
        it.each(['WEB-2147483648', 'WEB-9999999999', 'WEB', 'WEB-', 'WEB-0', 'WEB-x', 'W-1', 'ABCDEFG-1', '42', 'WEB-1-2', '', null])('rejects %p', (input) => {
            expect(parseTaskKey(input)).toBeNull();
        });
    });

    describe('suggestProjectKey', () => {
        it('uses the first letters of a one-word name', () => {
            expect(suggestProjectKey('Website')).toBe('WEB');
        });
        it('uses the initials of a multi-word name', () => {
            expect(suggestProjectKey('Mobile banking app')).toBe('MBA');
        });
        it('keeps a two-letter name whole', () => {
            expect(suggestProjectKey('HR')).toBe('HR');
        });
        it('transliterates Cyrillic', () => {
            expect(suggestProjectKey('Бухгалтерія')).toBe('BUK');
        });
        it('drops diacritics', () => {
            expect(suggestProjectKey('Équipe')).toBe('EQU');
        });
        it('caps initials at six letters', () => {
            expect(suggestProjectKey('a b c d e f g h')).toBe('ABCDEF');
        });
        it('is empty when the name has fewer than two Latin letters', () => {
            expect(suggestProjectKey('1 2 3')).toBe('');
            expect(suggestProjectKey('X')).toBe('');
            expect(suggestProjectKey('日本')).toBe('');
            expect(suggestProjectKey(null)).toBe('');
        });
    });
});
