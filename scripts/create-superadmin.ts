/**
 * Creates a dedicated superadmin account (see docs/adr/0001). The only way
 * to get one: no API can grant the role, and existing users are never
 * promoted. Prints a one-time password once; change it after first login.
 *
 * Usage (from repo root, with the app's DB_* env vars set):
 *   nvm use 24.19.0
 *   npm run superadmin:create -- ops@example.com
 *
 * Revoking: deactivate the account (isActive = 0).
 */
import 'reflect-metadata';
import { randomBytes } from 'crypto';
import * as bcrypt from 'bcrypt';
import dataSource from '../typeOrm.config';
import { createSuperadmin } from '../src/resources/users/utils/create-superadmin';

async function main (): Promise<void> {
    const email = process.argv[2];
    if (!email) {
        console.error('usage: npm run superadmin:create -- <email>');
        process.exit(2);
    }
    await dataSource.initialize();
    try {
        const result = await createSuperadmin(
            {
                emailExists: async (value) => {
                    const rows = await dataSource.query('SELECT 1 FROM "users" WHERE LOWER("email") = $1 LIMIT 1', [value]);
                    return rows.length > 0;
                },
                insert: async (row) => {
                    const columns = Object.keys(row);
                    const names = columns.map((column) => `"${column}"`).join(', ');
                    const placeholders = columns.map((_, index) => '$' + (index + 1)).join(', ');
                    const rows = await dataSource.query(
                        `INSERT INTO "users" (${names}) VALUES (${placeholders}) RETURNING "id"`,
                        Object.values(row),
                    );
                    return rows[0].id;
                },
            },
            email,
            {
                hash: (value) => bcrypt.hash(value, bcrypt.genSaltSync()),
                password: () => randomBytes(18).toString('base64url'),
            },
        );
        console.log(`superadmin #${result.id} created: ${result.email}`);
        console.log(`one-time password (shown once, change it after first login): ${result.password}`);
    } finally {
        await dataSource.destroy();
    }
}

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
});
