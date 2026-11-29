import { Role } from '@tslen-workhub/shared';
import { createSuperadmin, SuperadminStore } from '../../../../src/resources/users/utils/create-superadmin';

describe('createSuperadmin', () => {
    const store = (existing: string[] = []): jest.Mocked<SuperadminStore> => ({
        emailExists: jest.fn(async (email: string) => existing.includes(email)),
        insert: jest.fn<Promise<number>, [Record<string, unknown>]>(async () => 42),
    });
    const hash = jest.fn(async (value: string) => `hashed:${value}`);
    const password = () => 'one-time-secret';

    it('creates a fresh, active superadmin with no Company and a hashed one-time password', async () => {
        const s = store();
        await expect(createSuperadmin(s, '  Ops@Example.com ', { hash, password })).resolves.toEqual({ id: 42, email: 'ops@example.com', password: 'one-time-secret' });
        expect(s.insert).toHaveBeenCalledWith(expect.objectContaining({
            email: 'ops@example.com',
            role: Role.Superadmin,
            companyId: null,
            isActive: 1,
            password: 'hashed:one-time-secret',
        }));
    });

    it('never promotes an existing account', async () => {
        const s = store(['ops@example.com']);
        await expect(createSuperadmin(s, 'ops@example.com', { hash, password })).rejects.toThrow(/already exists/);
        expect(s.insert).not.toHaveBeenCalled();
    });

    it.each(['', 'not-an-email', 'a@b'])('rejects invalid email %p', async (email) => {
        await expect(createSuperadmin(store(), email, { hash, password })).rejects.toThrow(/email/);
    });
});
