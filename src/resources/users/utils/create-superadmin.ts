import { Role } from '@tslen-workhub/shared';

export interface SuperadminStore {
    emailExists (email: string): Promise<boolean>;
    insert (row: Record<string, unknown>): Promise<number>;
}

export interface SuperadminDeps {
    hash (value: string): Promise<string>;
    password (): string;
}

/**
 * Creates a dedicated superadmin account (ADR 0001): no Company, active,
 * with a random one-time password returned once for the operator to change.
 * It never promotes an existing user, because that would null their Company
 * and orphan their records.
 */
export async function createSuperadmin (
    store: SuperadminStore,
    rawEmail: string,
    deps: SuperadminDeps,
): Promise<{ id: number; email: string; password: string }> {
    const email = String(rawEmail ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error(`invalid email: "${rawEmail}"`);
    }
    if (await store.emailExists(email)) {
        throw new Error(`a user with email ${email} already exists; superadmin accounts are never promoted from existing users`);
    }
    const password = deps.password();
    const id = await store.insert({
        email,
        firstName: 'Superadmin',
        lastName: 'Operator',
        company: '',
        role: Role.Superadmin,
        companyId: null,
        isActive: 1,
        password: await deps.hash(password),
    });
    return { id, email, password };
}
