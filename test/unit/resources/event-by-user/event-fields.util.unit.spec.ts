import { Role } from '@tslen-workhub/shared';
import {
    isEventStaff,
    keepOwnAttendeeIds,
    needsReapproval,
    sanitizeEventCreate,
    sanitizeEventUpdate,
} from '../../../../src/resources/events-by-user/utils/event-fields.util';

const SERVER_OWNED = {
    id: 9,
    userId: 7,
    user: { id: 7 },
    secretToken: 'mine',
    googleId: 'g-1',
    googleMeetLink: 'https://meet.example/x',
    meetingLinkId: 3,
};

describe('event field rules', () => {
    describe('isEventStaff', () => {
        it.each([Role.Admin, Role.Manager, Role.Superadmin])('%s is Staff for events', (role) => {
            expect(isEventStaff(role)).toBe(true);
        });
        it('a plain user is not', () => {
            expect(isEventStaff(Role.User)).toBe(false);
        });
    });

    describe('sanitizeEventUpdate', () => {
        it('never lets the body change server-owned fields (id, owner, approval token, links)', () => {
            expect(sanitizeEventUpdate({ ...SERVER_OWNED, title: 't' }, Role.Admin)).toEqual({ title: 't' });
        });
        it('drops approval fields for a non-Staff caller (no self-approval)', () => {
            expect(sanitizeEventUpdate({ approved: 1, requestType: 'vacation', title: 't' }, Role.User)).toEqual({ title: 't' });
        });
        it('keeps approval fields for Staff, a superadmin included', () => {
            expect(sanitizeEventUpdate({ approved: 1, requestType: 'vacation' }, Role.Manager)).toEqual({ approved: 1, requestType: 'vacation' });
            expect(sanitizeEventUpdate({ approved: 1 }, Role.Superadmin)).toEqual({ approved: 1 });
        });
        it('reduces attendees to their id and email, so a row cannot be pointed at another event', () => {
            expect(sanitizeEventUpdate({ attendees: [{ id: 5, userEmail: 'a@x', eventId: 99, event: { id: 99 } }] }, Role.User))
                .toEqual({ attendees: [{ id: 5, userEmail: 'a@x' }] });
        });
    });

    describe('sanitizeEventCreate', () => {
        it('never lets the body pick the row, the owner, the approval token or links', () => {
            expect(sanitizeEventCreate({ ...SERVER_OWNED, title: 't' }, Role.Admin)).toEqual({ title: 't' });
        });
        it('attendees are always new rows: only their email is kept', () => {
            expect(sanitizeEventCreate({ attendees: [{ id: 5, userEmail: 'a@x', eventId: 99 }] }, Role.User))
                .toEqual({ attendees: [{ userEmail: 'a@x' }] });
        });
        it('a non-Staff request starts unapproved whatever the body says', () => {
            expect(sanitizeEventCreate({ isRequest: true, approved: 1 }, Role.User)).toEqual({ isRequest: true, approved: 0 });
        });
        it('a non-Staff absence starts unapproved even when not flagged as a request', () => {
            expect(sanitizeEventCreate({ isRequest: false, requestType: 'vacation', approved: 1 }, Role.User))
                .toEqual({ isRequest: false, requestType: 'vacation', approved: 0 });
        });
        it('Staff may create an already-approved request, a superadmin included', () => {
            expect(sanitizeEventCreate({ isRequest: true, approved: 1 }, Role.Admin)).toEqual({ isRequest: true, approved: 1 });
            expect(sanitizeEventCreate({ requestType: 'vacation', approved: 1 }, Role.Superadmin)).toEqual({ requestType: 'vacation', approved: 1 });
        });
        it("a user's own (non-absence) event is left alone", () => {
            expect(sanitizeEventCreate({ isRequest: false, requestType: 'own', approved: 1 }, Role.User))
                .toEqual({ isRequest: false, requestType: 'own', approved: 1 });
            expect(sanitizeEventCreate({ isRequest: false, approved: 1 }, Role.User)).toEqual({ isRequest: false, approved: 1 });
        });
    });

    describe('needsReapproval', () => {
        const approved = {
            requestType: 'vacation',
            approved: 1,
            start: new Date('2026-12-01T00:00:00.000Z'),
            end: new Date('2026-12-02T00:00:00.000Z'),
            timeOffset: 0,
        };
        it('a decided absence goes back to pending when its dates move', () => {
            expect(needsReapproval(approved, { end: '2026-12-31T00:00:00.000Z' })).toBe(true);
            expect(needsReapproval({ ...approved, approved: -1 }, { start: '2026-11-30T00:00:00.000Z' })).toBe(true);
            expect(needsReapproval(approved, { timeOffset: 120 })).toBe(true);
        });
        it('not when the dates are unchanged or only other fields change', () => {
            expect(needsReapproval(approved, { start: '2026-12-01T00:00:00.000Z', title: 'x' })).toBe(false);
            expect(needsReapproval(approved, { comment: 'c' })).toBe(false);
        });
        it('not for a pending request or a user\'s own event', () => {
            expect(needsReapproval({ ...approved, approved: 0 }, { end: '2026-12-31T00:00:00.000Z' })).toBe(false);
            expect(needsReapproval({ ...approved, requestType: 'own' }, { end: '2026-12-31T00:00:00.000Z' })).toBe(false);
            expect(needsReapproval({ ...approved, requestType: null }, { end: '2026-12-31T00:00:00.000Z' })).toBe(false);
        });
    });

    describe('keepOwnAttendeeIds', () => {
        it("keeps ids of the event's own attendees and drops any other id", () => {
            expect(keepOwnAttendeeIds([{ id: 1, userEmail: 'a' }, { id: 99, userEmail: 'b' }, { userEmail: 'c' }], [1, 2]))
                .toEqual([{ id: 1, userEmail: 'a' }, { userEmail: 'b' }, { userEmail: 'c' }]);
        });
        it('passes a missing attendee list through', () => {
            expect(keepOwnAttendeeIds(undefined, [1])).toBeUndefined();
        });
    });
});
