import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { timingSafeEqual } from 'crypto';
import { Caller } from '../../common/access/access.types';
import { MeetingLink } from '../meeting-links/entities/meeting-link.entity';
import { EventAttendees } from '../events-by-user/entities/event-attendees.entity';
import { hashApiToken } from '../api-tokens/utils/hash-token';
import { isMeetingLinkUsable } from '../meeting-links/utils/meeting-link-validity';
import { CallRegistry } from './call-registry.service';

const CALL_ROOM = /^call-[0-9a-f-]{36}$/;
const MEETING_ROOM = /^meeting-[0-9a-f-]{36}$/;

/**
 * Who may get a LiveKit token for a room. A Call room: only its two
 * participants, shortly after the accept. A Meeting room: the link's host,
 * an attendee of the linked event (by email, from any Company — see
 * docs/adr/0002-meetings-span-companies.md), or anyone presenting the link
 * token; never once the link is revoked or expired. Any other name: no one.
 */
@Injectable()
export class LiveKitRoomAuthorizer {
    constructor (
        @InjectRepository(MeetingLink) private readonly meetingLinks: Repository<MeetingLink>,
        @InjectRepository(EventAttendees) private readonly eventAttendees: Repository<EventAttendees>,
        private readonly callRegistry: CallRegistry,
    ) {}

    async mayJoin (caller: Pick<Caller, 'id' | 'email'>, roomName: string, linkToken?: string): Promise<boolean> {
        if (typeof roomName !== 'string') {
            return false;
        }
        if (CALL_ROOM.test(roomName)) {
            return this.callRegistry.canMint(roomName, caller.id);
        }
        if (MEETING_ROOM.test(roomName)) {
            return this.mayJoinMeeting(caller, roomName, linkToken);
        }
        return false;
    }

    private async mayJoinMeeting (caller: Pick<Caller, 'id' | 'email'>, roomName: string, linkToken?: string): Promise<boolean> {
        const link = await this.meetingLinks.findOne({ where: { roomName } });
        if (!link || !isMeetingLinkUsable(link)) {
            return false;
        }
        if (link.hostUserId === caller.id) {
            return true;
        }
        if (typeof linkToken === 'string' && linkToken && sameHash(hashApiToken(linkToken), link.token)) {
            return true;
        }
        const email = caller.email?.toLowerCase();
        if (!email) {
            return false;
        }
        const rows = await this.eventAttendees.find({ where: { event: { meetingLinkId: link.id } }, select: ['userEmail'] });
        return rows.some((row) => row.userEmail?.toLowerCase() === email);
    }
}

function sameHash (a: string, b: string): boolean {
    const left = Buffer.from(a);
    const right = Buffer.from(b ?? '');
    return left.length === right.length && timingSafeEqual(left, right);
}
