import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';

/** How long a Call invite rings before it can no longer be accepted. */
const INVITE_TTL_MS = 60_000;
/** How long after the accept both participants may still mint a LiveKit token (a running Call is unaffected). */
const MINT_WINDOW_MS = 120_000;

export type CallInvite = { id: string; callerId: number; calleeId: number; expiresAt: number };
export type Call = { roomName: string; participants: [number, number]; mintUntil: number };

/**
 * Pending Call invites and freshly started Calls, in memory: one backend
 * instance serves every socket, and both are short-lived. A restart only
 * drops invites still ringing and Calls whose tokens weren't minted yet.
 */
@Injectable()
export class CallRegistry {
    private readonly invites = new Map<string, CallInvite>();
    private readonly calls = new Map<string, Call>();

    invite (callerId: number, calleeId: number): CallInvite {
        this.prune();
        const invite = { id: randomUUID(), callerId, calleeId, expiresAt: Date.now() + INVITE_TTL_MS };
        this.invites.set(invite.id, invite);
        return invite;
    }

    /** The invite's callee accepts: the invite is consumed and a Call room is created for both. */
    accept (inviteId: string, calleeId: number): Call | null {
        const invite = this.pending(inviteId);
        if (!invite || invite.calleeId !== calleeId) {
            return null;
        }
        this.invites.delete(inviteId);
        const call: Call = {
            roomName: `call-${randomUUID()}`,
            participants: [invite.callerId, invite.calleeId],
            mintUntil: Date.now() + MINT_WINDOW_MS,
        };
        this.calls.set(call.roomName, call);
        return call;
    }

    /** Either participant ends a pending invite (callee rejects, caller cancels). */
    end (inviteId: string, userId: number): CallInvite | null {
        const invite = this.pending(inviteId);
        if (!invite || (invite.callerId !== userId && invite.calleeId !== userId)) {
            return null;
        }
        this.invites.delete(inviteId);
        return invite;
    }

    canMint (roomName: string, userId: number): boolean {
        const call = this.calls.get(roomName);
        return !!call && Date.now() <= call.mintUntil && call.participants.includes(userId);
    }

    private pending (inviteId: string): CallInvite | null {
        this.prune();
        return this.invites.get(inviteId) ?? null;
    }

    private prune (): void {
        const now = Date.now();
        for (const [id, invite] of this.invites) {
            if (invite.expiresAt < now) {
                this.invites.delete(id);
            }
        }
        for (const [room, call] of this.calls) {
            if (call.mintUntil < now) {
                this.calls.delete(room);
            }
        }
    }
}
