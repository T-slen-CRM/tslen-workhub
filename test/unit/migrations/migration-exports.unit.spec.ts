import { readdirSync, statSync } from 'fs';
import { join } from 'path';

/**
 * typeOrm.config.ts loads every file under migrations/ and treats every
 * export as a migration class (`new Export()`, then up/down), so a helper
 * exported from a migration file crashes `migration:run` on deploy.
 */
function migrationFiles (dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
            return migrationFiles(path);
        }
        return /\.ts$/.test(name) ? [path] : [];
    });
}

describe('migrations/', () => {
    const root = join(__dirname, '../../../migrations');

    it.each(migrationFiles(root).map((file) => [file.slice(root.length + 1), file]))(
        '%s exports only migration classes',
        async (_name, file) => {
            const exported = await import(file);
            const values = Object.values(exported);
            expect(values.length).toBeGreaterThan(0);
            for (const value of values) {
                expect(typeof value).toBe('function');
                const prototype = (value as { prototype?: Record<string, unknown> }).prototype;
                expect(typeof prototype?.up).toBe('function');
                expect(typeof prototype?.down).toBe('function');
            }
        },
    );
});
