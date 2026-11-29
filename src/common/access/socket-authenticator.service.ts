import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Socket } from 'socket.io';
import { Caller } from './access.types';
import { CallerService } from './caller.service';
import { isSuperadmin } from './tenant.util';

/** A rejected token or a Caller who may not connect, as opposed to an infrastructure failure. */
export class HandshakeAuthError extends Error {}

type HandshakeSocket = Pick<Socket, 'handshake' | 'emit' | 'disconnect'>;

/**
 * Who a socket belongs to, decided only from the JWT in the socket.io
 * handshake's `auth.token` and the Caller re-loaded from the DB. Nothing the
 * client puts in `handshake.query` or a message body is ever an identity.
 */
@Injectable()
export class SocketAuthenticator {
    constructor (
        private readonly jwtService: JwtService,
        private readonly configService: ConfigService,
        private readonly callerService: CallerService,
    ) {}

    /**
     * @param options.requireCompany refuse a Caller with no Company (the
     *   Superadmin): Direct chats, Calls and presence only exist inside one.
     */
    async authenticate (client: HandshakeSocket, options: { requireCompany?: boolean } = {}): Promise<Caller> {
        const token = client.handshake?.auth?.['token'];
        if (typeof token !== 'string' || !token) {
            throw new HandshakeAuthError();
        }
        let payload: { user?: { id?: unknown } };
        try {
            payload = await this.jwtService.verifyAsync(token, { secret: this.configService.get('JWT_SECRET') });
        } catch {
            throw new HandshakeAuthError();
        }
        const caller = await this.callerService.load(Number(payload?.user?.id));
        if (!caller || (options.requireCompany && (isSuperadmin(caller) || caller.companyId === null))) {
            throw new HandshakeAuthError();
        }
        return caller;
    }

    /**
     * Tells the client why, then disconnects. `auth_error` means retrying with
     * the same token is pointless; `connect_failed` means it's worth retrying.
     * socket.io-client never reconnects by itself after a server-side disconnect.
     */
    reject (client: HandshakeSocket, error: unknown): void {
        try {
            if (error instanceof HandshakeAuthError) {
                client.emit('auth_error', { reason: 'unauthorized' });
            } else {
                client.emit('connect_failed', { reason: 'server_error' });
            }
        } finally {
            client.disconnect(true);
        }
    }
}
