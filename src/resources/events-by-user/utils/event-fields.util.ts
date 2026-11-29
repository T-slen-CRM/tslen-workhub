import { Role } from '@tslen-workhub/shared';

/** Staff for event approvals; a superadmin acts as the Company's admin (ADR 0001). */
const STAFF = new Set<Role>([Role.Admin, Role.Manager, Role.Superadmin]);

/**
 * Set by the server, never by the client: the row and its owner, the
 * one-time approval token behind the public /approve/:token link, and the
 * Google / T-slen meeting links.
 */
const SERVER_OWNED_FIELDS = ['id', 'userId', 'user', 'secretToken', 'googleId', 'googleMeetLink', 'meetingLinkId'];

/** Approving a request (and its kind) is a Staff decision, never the owner's. */
const APPROVAL_FIELDS = ['approved', 'requestType'];

/** An event that isn't an absence: the owner's own calendar entry. */
const OWN_EVENT = 'own';

/** Dates that decide which days an absence covers. */
const DATE_FIELDS = ['start', 'end', 'timeOffset'] as const;

interface AttendeeRow {
    id?: number;
    userEmail?: string | null;
}

export function isEventStaff (role: Role): boolean {
    return STAFF.has(role);
}

/**
 * The body of PATCH /events-by-user/:id minus what the caller may not change:
 * server-owned fields are fixed, and only Staff touch approval fields.
 * Attendee ids are kept here and checked against the event by the service.
 */
export function sanitizeEventUpdate<T extends object> (body: T, role: Role): Partial<T> {
    const copy = withoutServerOwned(body);
    if (!isEventStaff(role)) {
        for (const field of APPROVAL_FIELDS) {
            delete copy[field];
        }
    }
    if (Array.isArray(copy.attendees)) {
        copy.attendees = copy.attendees.map((row: AttendeeRow) => pickAttendee(row, true));
    }
    return copy as Partial<T>;
}

/**
 * A new event is always a new row with new attendee rows. An absence created
 * by a non-Staff caller always starts unapproved, request flag or not: the
 * absence and calendar views only look at requestType and approved.
 */
export function sanitizeEventCreate<T extends object> (body: T, role: Role): T {
    const copy = withoutServerOwned(body);
    if (!isEventStaff(role) && (copy.isRequest || isAbsence(copy.requestType))) {
        copy.approved = 0;
    }
    if (Array.isArray(copy.attendees)) {
        copy.attendees = copy.attendees.map((row: AttendeeRow) => pickAttendee(row, false));
    }
    return copy as T;
}

/**
 * True when a non-Staff edit moves the dates of an absence Staff already
 * decided on: the decision covered the old dates, so it goes back to pending.
 */
export function needsReapproval (
    current: { requestType?: string | null; approved?: number | null } & Partial<Record<typeof DATE_FIELDS[number], unknown>>,
    patch: Partial<Record<string, unknown>>,
): boolean {
    if (!isAbsence(current.requestType) || !current.approved) {
        return false;
    }
    return DATE_FIELDS.some((field) => field in patch && !sameValue(patch[field], current[field]));
}

/**
 * Attendee ids pass only when they belong to the event being edited; any
 * other id is dropped so the row is inserted new instead of re-parenting
 * another event's attendee.
 */
export function keepOwnAttendeeIds<T extends AttendeeRow> (attendees: T[] | undefined, ownIds: number[]): T[] | undefined {
    if (!Array.isArray(attendees)) {
        return attendees;
    }
    const own = new Set(ownIds);
    return attendees.map((row) => {
        if (row.id === undefined || own.has(row.id)) {
            return row;
        }
        const rest = { ...row };
        delete rest.id;
        return rest;
    });
}

function withoutServerOwned (body: object): Record<string, any> {
    const copy = { ...body } as Record<string, any>;
    for (const field of SERVER_OWNED_FIELDS) {
        delete copy[field];
    }
    return copy;
}

function pickAttendee (row: AttendeeRow, keepId: boolean): AttendeeRow {
    return keepId && row?.id !== undefined
        ? { id: row.id, userEmail: row.userEmail }
        : { userEmail: row?.userEmail };
}

function isAbsence (requestType: unknown): boolean {
    return typeof requestType === 'string' && requestType !== '' && requestType !== OWN_EVENT;
}

function sameValue (next: unknown, previous: unknown): boolean {
    if (next === previous) {
        return true;
    }
    if (next === null || next === undefined || previous === null || previous === undefined) {
        return false;
    }
    if (typeof next === 'number' || typeof previous === 'number') {
        return Number(next) === Number(previous);
    }
    return new Date(next as string).getTime() === new Date(previous as string).getTime();
}
