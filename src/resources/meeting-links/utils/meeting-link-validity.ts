import { MeetingLink } from '../entities/meeting-link.entity';

/** A meeting link can still be used to join: not revoked and not past its expiry. */
export function isMeetingLinkUsable (link: Pick<MeetingLink, 'revokedAt' | 'expiresAt'>, now = Date.now()): boolean {
    return !link.revokedAt && !(link.expiresAt && new Date(link.expiresAt).getTime() < now);
}
