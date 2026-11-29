import { Namespace, Server } from 'socket.io';
import { CallerService } from './caller.service';

type SocketData = { callerId?: number } & Record<string, unknown>;
type SweepableSocket = { data: SocketData; disconnect(close?: boolean): unknown };
type SocketSource = Pick<Server | Namespace, 'fetchSockets'>;

async function sockets (server: SocketSource): Promise<SweepableSocket[]> {
    return (await server.fetchSockets()) as unknown as SweepableSocket[];
}

/** Drops every socket whose handshake data matches; the clients reconnect and are re-checked from scratch. */
export async function disconnectSocketsWhere (server: SocketSource, matches: (data: SocketData) => boolean): Promise<void> {
    for (const socket of await sockets(server)) {
        if (matches(socket.data ?? {})) {
            socket.disconnect(true);
        }
    }
}

/**
 * Drops the sockets of users who stopped being Active users without any
 * change event (their last day in the Company passed). Sockets still in the
 * handshake (no callerId yet) are left to handleConnection.
 */
export async function disconnectInactiveSockets (server: SocketSource, callerService: CallerService): Promise<void> {
    const byUser = new Map<number, SweepableSocket[]>();
    for (const socket of await sockets(server)) {
        const callerId = socket.data?.callerId;
        if (callerId !== undefined) {
            byUser.set(callerId, [...(byUser.get(callerId) ?? []), socket]);
        }
    }
    for (const [userId, userSockets] of byUser) {
        if (!(await callerService.load(userId))) {
            userSockets.forEach((socket) => socket.disconnect(true));
        }
    }
}
