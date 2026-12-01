import { QueryRunner } from 'typeorm';
import { generateProjectKeys, isValidProjectKey } from '@tslen-workhub/shared';
import { AddProjectAndTaskKeys1796100000000 } from '../../../migrations/add-project-and-task-keys/1796100000000-AddProjectAndTaskKeys';

describe('AddProjectAndTaskKeys migration', () => {
    describe('generateProjectKeys', () => {
        it('derives a key from each name', () => {
            const keys = generateProjectKeys([
                { id: 1, companyId: 1, name: 'Website' },
                { id: 2, companyId: 1, name: 'Mobile app' },
            ]);
            expect(keys).toEqual(new Map([[1, 'WEB'], [2, 'MA']]));
        });

        it('falls back to PRJ for a non-Latin, too short or empty name', () => {
            const keys = generateProjectKeys([
                { id: 1, companyId: 1, name: '日本' },
                { id: 2, companyId: 2, name: 'X' },
                { id: 3, companyId: 3, name: null },
            ]);
            expect([...keys.values()]).toEqual(['PRJ', 'PRJ', 'PRJ']);
        });

        it('transliterates a Cyrillic name', () => {
            expect(generateProjectKeys([{ id: 1, companyId: 1, name: 'Бухгалтерія' }]).get(1)).toBe('BUK');
        });

        it('makes colliding keys unique within a Company, lower id first', () => {
            const keys = generateProjectKeys([
                { id: 3, companyId: 1, name: 'Website v2' },
                { id: 1, companyId: 1, name: 'Website' },
                { id: 2, companyId: 1, name: 'Webshop' },
                { id: 4, companyId: 1, name: 'Web' },
            ]);
            expect(keys.get(1)).toBe('WEB');
            expect(keys.get(2)).toBe('WEBS');
            // 'Website v2' → initials 'WV'
            expect(keys.get(3)).toBe('WV');
            expect(keys.get(4)).toBe('WEBA');
        });

        it('lets two Companies keep the same key', () => {
            const keys = generateProjectKeys([
                { id: 1, companyId: 1, name: 'Website' },
                { id: 2, companyId: 2, name: 'Website' },
            ]);
            expect(keys).toEqual(new Map([[1, 'WEB'], [2, 'WEB']]));
        });

        it('keeps every key valid and unique even for many same-named Projects', () => {
            const projects = Array.from({ length: 300 }, (_, index) => ({ id: index + 1, companyId: 7, name: 'Ops' }));
            const keys = [...generateProjectKeys(projects).values()];
            expect(keys).toHaveLength(300);
            expect(new Set(keys).size).toBe(300);
            expect(keys.every((key) => isValidProjectKey(key))).toBe(true);
        });
    });

    describe('up', () => {
        it('stores a changeable generated key for every Project and numbers the tasks', async () => {
            const queries: { sql: string; params?: unknown[] }[] = [];
            const queryRunner = {
                query: jest.fn(async (sql: string, params?: unknown[]) => {
                    queries.push({ sql, params });
                    if (sql.startsWith('SELECT "id", "companyId", "name" FROM "taskProject"')) {
                        return [
                            { id: 1, companyId: 1, name: 'Website' },
                            { id: 2, companyId: 1, name: 'Web' },
                        ];
                    }
                    return [];
                }),
            } as unknown as QueryRunner;

            await new AddProjectAndTaskKeys1796100000000().up(queryRunner);

            const keyUpdates = queries.filter((q) => q.sql.startsWith('UPDATE "taskProject" SET "key"'));
            expect(keyUpdates.map((q) => q.params)).toEqual([['WEB', 1], ['WEBA', 2]]);
            expect(keyUpdates[0].sql).toContain('"keyChangeable" = true');
            const sql = queries.map((q) => q.sql).join('\n');
            expect(sql).toContain('ALTER TABLE "taskProject" ALTER COLUMN "key" SET NOT NULL');
            expect(sql).toContain('ROW_NUMBER() OVER (PARTITION BY "projectId"');
            expect(sql).toContain('SET "lastTaskNumber"');
            expect(sql).toContain('CREATE TABLE "taskKeyAlias"');
            expect(sql).toContain('ALTER TABLE "taskProject" ADD "previousKey" character varying(6)');
            expect(sql).toContain('CREATE UNIQUE INDEX "taskProject_companyId_previousKey_uq" ON "taskProject" ("companyId", "previousKey") WHERE "previousKey" IS NOT NULL');
            // Keys are set before the NOT NULL and unique constraints go on.
            const lastKeyUpdate = queries.lastIndexOf(keyUpdates[keyUpdates.length - 1]);
            const notNull = queries.findIndex((q) => q.sql.includes('ALTER COLUMN "key" SET NOT NULL'));
            expect(lastKeyUpdate).toBeLessThan(notNull);
        });
    });
});
