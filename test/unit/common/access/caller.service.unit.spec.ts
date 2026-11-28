import { Role } from '@tslen-workhub/shared';
import { CallerService } from '../../../../src/common/access/caller.service';
import { UsersRepository } from '../../../../src/resources/users/users.repository';

function build (row: unknown) {
    const repo = { findOneByCondition: jest.fn().mockResolvedValue(row) };
    return { service: new CallerService(repo as unknown as UsersRepository), repo };
}

describe('CallerService.load', () => {
    it('returns null for inactive user', async () => {
        const { service } = build({ id: 1, role: Role.User, companyId: 1, email: 'a@example.com', isActive: 0, lastDayInCompany: null });
        await expect(service.load(1)).resolves.toBeNull();
    });

    it('returns null for missing user', async () => {
        const { service } = build(null);
        await expect(service.load(1)).resolves.toBeNull();
    });

    it('returns null for non-integer id without querying', async () => {
        const { service, repo } = build(null);
        await expect(service.load(1.5)).resolves.toBeNull();
        expect(repo.findOneByCondition).not.toHaveBeenCalled();
    });

    it('returns only the caller fields for an active user', async () => {
        const { service, repo } = build({ id: 1, role: Role.Admin, companyId: 2, email: 'a@example.com', isActive: 1, lastDayInCompany: null });
        await expect(service.load(1)).resolves.toEqual({ id: 1, role: Role.Admin, companyId: 2, email: 'a@example.com' });
        expect(repo.findOneByCondition).toHaveBeenCalledWith({
            where: { id: 1 },
            select: ['id', 'role', 'companyId', 'email', 'isActive', 'lastDayInCompany'],
        });
    });
});
