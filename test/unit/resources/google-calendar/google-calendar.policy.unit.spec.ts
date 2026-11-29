import { Role } from '@tslen-workhub/shared';
import { Caller } from '../../../../src/common/access/access.types';
import { GoogleCalendarPolicy } from '../../../../src/resources/google-calendar/google-calendar.policy';
import { GoogleCalendarRepository } from '../../../../src/resources/google-calendar/google-calendar.repository';

const caller = (role: Role, id = 1): Caller => ({ id, role, companyId: 1, email: 'c@example.com' });

describe('GoogleCalendarPolicy', () => {
    const repository = { findOwner: jest.fn() };
    const policy = new GoogleCalendarPolicy(repository as unknown as GoogleCalendarRepository);

    it('resolve: the calendar\'s user and their Company', async () => {
        repository.findOwner.mockResolvedValueOnce({ userId: 2, companyId: 1 }).mockResolvedValueOnce(null);
        await expect(policy.resolve(3)).resolves.toEqual({ userId: 2, companyId: 1 });
        await expect(policy.resolve(4)).resolves.toBeNull();
    });

    it('delete: owner or same-Company Staff (the Company check is the evaluator\'s)', () => {
        const owner = { userId: 2, companyId: 1 };
        expect(policy.can(caller(Role.User, 2), owner, 'delete')).toBe(true);
        expect(policy.can(caller(Role.User, 3), owner, 'delete')).toBe(false);
        expect(policy.can(caller(Role.Manager, 3), owner, 'delete')).toBe(true);
        expect(policy.can(caller(Role.Admin, 3), owner, 'delete')).toBe(true);
    });
});

describe('GoogleCalendarController declarations', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { ACCESS_KEY } = require('../../../../src/common/access/access.decorators');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { GoogleCalendarController } = require('../../../../src/resources/google-calendar/google-calendar.controller');

    it('remove goes through the googleCalendar policy (not a Company-blind role check)', () => {
        expect(Reflect.getMetadata(ACCESS_KEY, GoogleCalendarController.prototype.remove)).toMatchObject({ resource: 'googleCalendar', action: 'delete' });
    });
});
