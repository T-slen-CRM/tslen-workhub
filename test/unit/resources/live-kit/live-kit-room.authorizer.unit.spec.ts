import { Repository } from 'typeorm';
import { Role } from '@tslen-workhub/shared';
import { LiveKitRoomAuthorizer } from '../../../../src/resources/live-kit/live-kit-room.authorizer';
import { CallRegistry } from '../../../../src/resources/live-kit/call-registry.service';
import { MeetingLink } from '../../../../src/resources/meeting-links/entities/meeting-link.entity';
import { EventAttendees } from '../../../../src/resources/events-by-user/entities/event-attendees.entity';
import { hashApiToken } from '../../../../src/resources/api-tokens/utils/hash-token';
import { Caller } from '../../../../src/common/access/access.types';

describe('LiveKitRoomAuthorizer', () => {
    const host: Caller = { id: 1, role: Role.User, companyId: 1, email: 'host@example.com' };
    const attendee: Caller = { id: 2, role: Role.User, companyId: 2, email: 'Guest.Person@example.com' };
    const stranger: Caller = { id: 3, role: Role.User, companyId: 1, email: 'stranger@example.com' };
    const room = 'meeting-11111111-1111-1111-1111-111111111111';

    let link: Partial<MeetingLink>;
    let attendeeRows: { userEmail: string | null }[];
    let registry: CallRegistry;
    let authorizer: LiveKitRoomAuthorizer;
    let links: { findOne: jest.Mock };
    let attendees: { find: jest.Mock };

    beforeEach(() => {
        link = { id: 5, roomName: room, hostUserId: host.id, token: hashApiToken('link-secret'), expiresAt: null, revokedAt: null };
        attendeeRows = [{ userEmail: 'guest.person@example.com' }, { userEmail: null }];
        links = { findOne: jest.fn(async ({ where }: { where: { roomName: string } }) => (where.roomName === link.roomName ? link : null)) };
        attendees = { find: jest.fn(async () => attendeeRows) };
        registry = new CallRegistry();
        authorizer = new LiveKitRoomAuthorizer(
            links as unknown as Repository<MeetingLink>,
            attendees as unknown as Repository<EventAttendees>,
            registry,
        );
    });

    describe('Meeting rooms', () => {
        it('allows the host', async () => {
            await expect(authorizer.mayJoin(host, room)).resolves.toBe(true);
        });

        it('allows an attendee of the linked event by email, case-insensitively, whatever their Company', async () => {
            await expect(authorizer.mayJoin(attendee, room)).resolves.toBe(true);
            expect(attendees.find).toHaveBeenCalledWith(expect.objectContaining({ where: { event: { meetingLinkId: 5 } } }));
        });

        it('allows anyone presenting the link token', async () => {
            await expect(authorizer.mayJoin(stranger, room, 'link-secret')).resolves.toBe(true);
        });

        it('refuses anyone else, or a wrong link token', async () => {
            await expect(authorizer.mayJoin(stranger, room)).resolves.toBe(false);
            await expect(authorizer.mayJoin(stranger, room, 'guess')).resolves.toBe(false);
        });

        it.each([
            ['revoked', { revokedAt: new Date('2026-01-01') }],
            ['expired', { expiresAt: new Date('2000-01-01') }],
        ])('refuses even the host once the link is %s', async (_label, change) => {
            Object.assign(link, change);
            await expect(authorizer.mayJoin(host, room)).resolves.toBe(false);
            await expect(authorizer.mayJoin(stranger, room, 'link-secret')).resolves.toBe(false);
        });

        it('refuses a meeting room no link has', async () => {
            await expect(authorizer.mayJoin(host, 'meeting-22222222-2222-2222-2222-222222222222')).resolves.toBe(false);
        });
    });

    describe('Call rooms', () => {
        it('allows only the Call\'s two participants', async () => {
            const call = registry.accept(registry.invite(host.id, stranger.id).id, stranger.id)!;
            await expect(authorizer.mayJoin(host, call.roomName)).resolves.toBe(true);
            await expect(authorizer.mayJoin(stranger, call.roomName)).resolves.toBe(true);
            await expect(authorizer.mayJoin(attendee, call.roomName)).resolves.toBe(false);
        });

        it('refuses a Call room the server never created', async () => {
            await expect(authorizer.mayJoin(host, 'call-00000000-0000-0000-0000-000000000000')).resolves.toBe(false);
        });
    });

    it.each([
        ['a free-form name', 'admin-private-standup'],
        ['the old client-built call room', btoa('room-1-3')],
        ['an empty name', ''],
        ['a non-string', 42 as unknown as string],
    ])('refuses %s', async (_label, name) => {
        await expect(authorizer.mayJoin(host, name)).resolves.toBe(false);
        expect(links.findOne).not.toHaveBeenCalled();
    });
});
