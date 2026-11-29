import { OnModuleInit, UsePipes, ValidationPipe } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import {
    MessageBody, ConnectedSocket,
    SubscribeMessage,
    WebSocketGateway,
    WebSocketServer,
    OnGatewayConnection,
    OnGatewayDisconnect,
    WsException,
} from '@nestjs/websockets';

import { Server, Socket } from 'socket.io';
import { SocketAuthenticator } from '../../../common/access/socket-authenticator.service';
import { CallerService } from '../../../common/access/caller.service';
import { Caller } from '../../../common/access/access.types';
import { UsersRepository } from '../../users/users.repository';
import { Users } from '../../users/entities/users.entity';
import { CallRegistry } from '../call-registry.service';
import { AnswerCallDto, StartCallDto } from '../dto/gateway.live-kit.dto';
import { UserAccessNotifier } from '../../../common/access/user-access-notifier.service';
import { disconnectInactiveSockets, disconnectSocketsWhere } from '../../../common/access/socket-access';

export const enum LiveKitEvents  {
  REGISTER = 'register',
  INCOMING_CALL = 'incoming_call',
  CALL_ACCEPTED = 'call_accepted',
  CALL_REJECTED = 'call_rejected',
  ONLINE_USERS = 'online_users',
  NOTIFICATION = 'notification',
}

const forbidden = (): WsException => new WsException({ status: 403, message: 'Forbidden' });

export const liveKitUserRoom = (userId: number): string => `user:${userId}`;
export const liveKitCompanyRoom = (companyId: number): string => `company:${companyId}`;

/** Set by handleConnection only; never taken from the client. */
type LiveKitSocketData = { callerId?: number; companyId?: number };
type LiveKitSocket = Socket & { data: LiveKitSocketData };

// Presence, notifications and Call signalling. The user comes from the
// handshake's `auth.token` only; each socket joins its user's room (every
// tab gets that user's notifications) and its Company's room (presence is
// sent per Company and lists only that Company's users).
@WebSocketGateway({
    namespace: 'live-kit',
    cors: {
        origin: '*',
    },
})
export class LiveKitGateway implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit {
    /** userId → its Company and its connected socket ids. */
    private readonly online = new Map<number, { companyId: number; sockets: Set<string> }>();

    @WebSocketServer()
        server: Server;

    constructor (
        private readonly socketAuthenticator: SocketAuthenticator,
        private readonly callerService: CallerService,
        private readonly usersRepository: UsersRepository,
        private readonly callRegistry: CallRegistry,
        private readonly userAccessNotifier: UserAccessNotifier,
    ) {}

    /** A user's role, Company or active status changed: drop their sockets; the reconnect re-checks them. */
    onModuleInit (): void {
        this.userAccessNotifier.onChange((userId) => disconnectSocketsWhere(this.server, (data) => data.callerId === userId));
    }

    /** A last day in the Company passing fires no event, so connected users are re-checked every 15 minutes. */
    @Interval(15 * 60 * 1000)
    async sweepInactiveSockets (): Promise<void> {
        await disconnectInactiveSockets(this.server, this.callerService);
    }

    async handleConnection (client: LiveKitSocket): Promise<void> {
        try {
            const caller = await this.socketAuthenticator.authenticate(client, { requireCompany: true });
            const companyId = caller.companyId as number;
            await client.join([liveKitUserRoom(caller.id), liveKitCompanyRoom(companyId)]);
            // Disconnected while the handshake was being checked: its
            // handleDisconnect already ran with nothing to clean up, so
            // tracking it now would leave a ghost online entry.
            if (!client.connected) {
                return;
            }
            client.data = { callerId: caller.id, companyId };
            const entry = this.online.get(caller.id) ?? { companyId, sockets: new Set<string>() };
            entry.sockets.add(client.id);
            this.online.set(caller.id, entry);
            this.broadcastOnlineUsers(companyId);
        } catch (error) {
            this.socketAuthenticator.reject(client, error);
        }
    }

    handleDisconnect (@ConnectedSocket() client: LiveKitSocket) {
        const { callerId, companyId } = client.data ?? {};
        if (callerId === undefined || companyId === undefined) {
            return;
        }
        const entry = this.online.get(callerId);
        entry?.sockets.delete(client.id);
        if (entry && entry.sockets.size === 0) {
            this.online.delete(callerId);
        }
        this.broadcastOnlineUsers(companyId);
    }

    /** Kept for clients that still send it after connecting; the body is ignored. */
    @SubscribeMessage(LiveKitEvents.REGISTER)
    async register (@MessageBody() _data: unknown, @ConnectedSocket() client: LiveKitSocket) {
        const { companyId } = client.data ?? {};
        if (companyId !== undefined) {
            client.emit(LiveKitEvents.ONLINE_USERS, this.onlineUsersMessage(companyId));
        }
        return undefined;
    }

    isOnline (userId: number): boolean {
        return this.online.has(Number(userId));
    }

    /**
     * Starts a Call invite to an online Active user of the caller's Company
     * and acks its id, so the caller can cancel it. Unknown, offline,
     * other-Company and self callees are refused alike, through the ack
     * (`inviteId: null`) rather than a socket `exception`, so the client can
     * tell this refusal apart from any other handler's error.
     */
    @UsePipes(new ValidationPipe({ transform: true }))
    @SubscribeMessage(LiveKitEvents.INCOMING_CALL)
    async incoming (@MessageBody() data: StartCallDto, @ConnectedSocket() client: LiveKitSocket): Promise<{ inviteId: string | null }> {
        const caller = await this.callerOf(client);
        const calleeId = Number(data?.calleeId);
        const callee = Number.isInteger(calleeId) && calleeId !== caller.id ? await this.callerService.load(calleeId) : null;
        if (!callee || callee.companyId !== caller.companyId || !this.isOnline(callee.id)) {
            return { inviteId: null };
        }
        const profile = await this.usersRepository.findOneByCondition({
            where: { id: caller.id },
            select: ['id', 'firstName', 'lastName', 'avatar'],
        } as never) as Pick<Users, 'firstName' | 'lastName' | 'avatar'> | null;
        const invite = this.callRegistry.invite(caller.id, callee.id);
        this.server.to(liveKitUserRoom(callee.id)).emit(LiveKitEvents.INCOMING_CALL, {
            inviteId: invite.id,
            callerId: caller.id,
            callerName: profile?.firstName ?? '',
            callerLastName: profile?.lastName ?? '',
            calleeId: callee.id,
            img: profile?.avatar ?? null,
        });
        return { inviteId: invite.id };
    }

    /** Only the invite's callee accepts; every tab of both participants gets the same server-made Call room. */
    @UsePipes(new ValidationPipe({ transform: true }))
    @SubscribeMessage(LiveKitEvents.CALL_ACCEPTED)
    async accept (@MessageBody() data: AnswerCallDto, @ConnectedSocket() client: LiveKitSocket) {
        const callee = await this.callerOf(client);
        const inviteId = String(data?.inviteId);
        const call = this.callRegistry.accept(inviteId, callee.id);
        if (!call) {
            throw forbidden();
        }
        const [callerId, calleeId] = call.participants;
        // inviteId lets the callee's other tabs stop ringing for this invite.
        const payload = { inviteId, roomName: call.roomName, callerId, calleeId };
        for (const userId of call.participants) {
            this.server.to(liveKitUserRoom(userId)).emit(LiveKitEvents.CALL_ACCEPTED, payload);
        }
        return undefined;
    }

    /** Either participant ends a pending invite (callee rejects, caller cancels); every tab of both is told. */
    @UsePipes(new ValidationPipe({ transform: true }))
    @SubscribeMessage(LiveKitEvents.CALL_REJECTED)
    async reject (@MessageBody() data: AnswerCallDto, @ConnectedSocket() client: LiveKitSocket) {
        const user = await this.callerOf(client);
        const invite = this.callRegistry.end(String(data?.inviteId), user.id);
        if (!invite) {
            throw forbidden();
        }
        // Both participants: the other one learns the Call is off, and the
        // ender's own other tabs stop ringing for it.
        const payload = { inviteId: invite.id, callerId: invite.callerId, calleeId: invite.calleeId };
        for (const userId of [invite.callerId, invite.calleeId]) {
            this.server.to(liveKitUserRoom(userId)).emit(LiveKitEvents.CALL_REJECTED, payload);
        }
        return undefined;
    }

    /** The socket's user re-loaded per message, so a deactivated user is refused even on a live socket. */
    private async callerOf (client: LiveKitSocket): Promise<Caller> {
        const callerId = client?.data?.callerId;
        const caller = callerId === undefined ? null : await this.callerService.load(callerId);
        if (!caller) {
            throw new WsException('Unauthorized');
        }
        return caller;
    }

    private onlineUsersMessage (companyId: number): string {
        const users = [...this.online].filter(([, entry]) => entry.companyId === companyId).map(([id]) => id);
        return JSON.stringify({ users });
    }

    private broadcastOnlineUsers (companyId: number): void {
        this.server.to(liveKitCompanyRoom(companyId)).emit(LiveKitEvents.ONLINE_USERS, this.onlineUsersMessage(companyId));
    }

    public notifyUser (userId: number, payload: unknown): void {
        this.server.to(liveKitUserRoom(Number(userId))).emit(LiveKitEvents.NOTIFICATION, payload);
    }
}
