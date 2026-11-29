import { WsException } from '@nestjs/websockets';
import { Role } from '@tslen-workhub/shared';
import { ChatGateway, directChatRoom } from '../../../../src/resources/chat/chat.gateway';
import { MessagesService } from '../../../../src/resources/messages/messages.service';
import { NotificationsService } from '../../../../src/resources/notifications/notifications.service';
import { LiveKitGateway } from '../../../../src/resources/live-kit/gateway/live-kit.gateway';
import {
    HandshakeAuthError,
    SocketAuthenticator,
} from '../../../../src/common/access/socket-authenticator.service';
import { CallerService } from '../../../../src/common/access/caller.service';
import { UsersRepository } from '../../../../src/resources/users/users.repository';
import { Caller } from '../../../../src/common/access/access.types';
import { UserAccessNotifier } from '../../../../src/common/access/user-access-notifier.service';

type PeerRow = { id: number; companyId: number | null; isActive: number; lastDayInCompany: Date | null };

describe('ChatGateway', () => {
    const alice: Caller = { id: 9, role: Role.User, companyId: 1, email: 'alice@example.com' };
    const bob: PeerRow = { id: 15, companyId: 1, isActive: 1, lastDayInCompany: null };
    const outsider: PeerRow = { id: 40, companyId: 2, isActive: 1, lastDayInCompany: null };

    let gateway: ChatGateway;
    let messagesService: { saveMessage: jest.Mock; findMessagesByRoom: jest.Mock };
    let notificationsService: { createForUser: jest.Mock };
    let liveKitGateway: { notifyUser: jest.Mock };
    let authenticator: { authenticate: jest.Mock; reject: jest.Mock };
    let callers: { load: jest.Mock };
    let users: { findOneByCondition: jest.Mock };
    let peers: Map<number, PeerRow>;
    let emittedToRoom: { room: string; event: string; payload: unknown }[];
    let notifier: UserAccessNotifier;
    let liveSockets: { data: Record<string, unknown>; disconnect: jest.Mock }[];

    beforeEach(() => {
        messagesService = {
            saveMessage: jest.fn().mockResolvedValue(undefined),
            findMessagesByRoom: jest.fn().mockResolvedValue([]),
        };
        notificationsService = {
            createForUser: jest.fn().mockResolvedValue({ id: 1, userId: 15, title: 'New message', message: 'hello', isRead: 0 }),
        };
        liveKitGateway = { notifyUser: jest.fn() };
        authenticator = { authenticate: jest.fn().mockResolvedValue(alice), reject: jest.fn() };
        callers = { load: jest.fn().mockResolvedValue(alice) };
        peers = new Map([[bob.id, bob], [outsider.id, outsider]]);
        users = {
            findOneByCondition: jest.fn(async ({ where }: { where: { id: number } }) => peers.get(where.id) ?? null),
        };
        gateway = new ChatGateway(
            messagesService as unknown as MessagesService,
            notificationsService as unknown as NotificationsService,
            liveKitGateway as unknown as LiveKitGateway,
            authenticator as unknown as SocketAuthenticator,
            callers as unknown as CallerService,
            users as unknown as UsersRepository,
            notifier = new UserAccessNotifier(),
        );
        liveSockets = [];
        emittedToRoom = [];
        gateway.server = {
            fetchSockets: jest.fn(async () => liveSockets),
            to: (room: string) => ({
                emit: (event: string, payload: unknown) => emittedToRoom.push({ room, event, payload }),
            }),
        } as never;
    });

    function handshakeSocket (auth: Record<string, unknown>, query: Record<string, unknown> = {}) {
        const toEmit = jest.fn();
        return {
            id: 'sock-1',
            handshake: { auth, query, headers: {} },
            data: {} as Record<string, unknown>,
            join: jest.fn(),
            emit: jest.fn(),
            to: jest.fn(() => ({ emit: toEmit })),
            disconnect: jest.fn(),
        };
    }

    /** A socket that already passed the handshake with Bob as the peer. */
    function connected () {
        return {
            data: { callerId: alice.id, peerId: bob.id, chatRoomId: '9_15' },
            emit: jest.fn(),
        } as never;
    }

    describe('directChatRoom', () => {
        it('is the same for both users, smaller id first', () => {
            expect(directChatRoom(15, 9)).toBe('9_15');
            expect(directChatRoom(9, 15)).toBe('9_15');
        });
    });

    describe('handleConnection', () => {
        it('requires a Company of the caller (refuses the Superadmin)', async () => {
            await gateway.handleConnection(handshakeSocket({ token: 't', peerId: 15 }) as never);
            expect(authenticator.authenticate).toHaveBeenCalledWith(expect.anything(), { requireCompany: true });
        });

        it('builds the room from the caller and peerId, ignoring any userId / chatRoomId in the query', async () => {
            const s = handshakeSocket({ token: 't', peerId: 15 }, { userId: '40', chatRoomId: '2_40' });
            await gateway.handleConnection(s as never);
            expect(s.join).toHaveBeenCalledWith('9_15');
            expect(s.data).toEqual({ callerId: 9, peerId: 15, chatRoomId: '9_15' });
            expect(messagesService.findMessagesByRoom).toHaveBeenCalledWith('9_15', 50);
            expect(authenticator.reject).not.toHaveBeenCalled();
        });

        it('accepts peerId sent as a numeric string', async () => {
            const s = handshakeSocket({ token: 't', peerId: '15' });
            await gateway.handleConnection(s as never);
            expect(s.join).toHaveBeenCalledWith('9_15');
        });

        it.each([
            ['a peer of another Company', 40],
            ['an unknown peer', 999],
            ['the caller themself', 9],
            ['a missing peerId', undefined],
            ['a non-numeric peerId', 'abc'],
        ])('refuses %s the same way, joining nothing and loading no history', async (_label, peerId) => {
            const s = handshakeSocket({ token: 't', peerId });
            await gateway.handleConnection(s as never);
            expect(authenticator.reject).toHaveBeenCalledWith(s, expect.any(HandshakeAuthError));
            expect(s.join).not.toHaveBeenCalled();
            expect(messagesService.findMessagesByRoom).not.toHaveBeenCalled();
        });

        it('lets the caller open a Direct chat with a peer who is no longer active (history stays readable)', async () => {
            peers.set(bob.id, { ...bob, isActive: 0 });
            const s = handshakeSocket({ token: 't', peerId: 15 });
            await gateway.handleConnection(s as never);
            expect(s.join).toHaveBeenCalledWith('9_15');
            expect(s.emit).toHaveBeenCalledWith('chatHistory', []);
        });

        it('passes a refused token to reject, joining nothing', async () => {
            const error = new HandshakeAuthError();
            authenticator.authenticate.mockRejectedValue(error);
            const s = handshakeSocket({ peerId: 15 });
            await gateway.handleConnection(s as never);
            expect(authenticator.reject).toHaveBeenCalledWith(s, error);
            expect(s.join).not.toHaveBeenCalled();
        });
    });

    describe('handleMessage', () => {
        it('broadcasts to the socket\'s own room, never one named in the body', async () => {
            await gateway.handleMessage({ content: 'hello', chatRoomId: '2_40' } as never, connected());

            expect(emittedToRoom).toEqual([
                { room: '9_15', event: 'message', payload: expect.objectContaining({ senderId: '9', chatRoomId: '9_15', content: 'hello' }) },
            ]);
            expect(messagesService.saveMessage).toHaveBeenCalledWith(
                expect.objectContaining({ senderId: '9', chatRoomId: '9_15', content: 'hello' }),
            );
        });

        it('notifies the peer of the socket, not anyone parsed from a body room', async () => {
            const created = { id: 42, userId: 15, title: 'New message', message: 'hello there', isRead: 0 };
            notificationsService.createForUser.mockResolvedValue(created);

            await gateway.handleMessage({ content: 'hello there', chatRoomId: '9_40' } as never, connected());

            expect(notificationsService.createForUser).toHaveBeenCalledWith(15, 'New message', 'hello there');
            expect(liveKitGateway.notifyUser).toHaveBeenCalledWith(15, created);
        });

        it('refuses a socket that never finished the handshake', async () => {
            await expect(gateway.handleMessage({ content: 'hi' }, { data: {}, emit: jest.fn() } as never))
                .rejects.toBeInstanceOf(WsException);
            expect(messagesService.saveMessage).not.toHaveBeenCalled();
        });

        it('refuses a sender who was deactivated after connecting', async () => {
            callers.load.mockResolvedValue(null);
            await expect(gateway.handleMessage({ content: 'hi' }, connected())).rejects.toBeInstanceOf(WsException);
            expect(messagesService.saveMessage).not.toHaveBeenCalled();
            expect(emittedToRoom).toHaveLength(0);
        });

        it.each([
            ['no longer active', { ...bob, isActive: 0 }],
            ['past their last day', { ...bob, lastDayInCompany: new Date('2000-01-01') }],
            ['moved to another Company', { ...bob, companyId: 2 }],
        ])('refuses sending to a peer who is %s: nothing saved, broadcast or notified', async (_label, row) => {
            peers.set(bob.id, row);
            await expect(gateway.handleMessage({ content: 'hi' }, connected())).rejects.toBeInstanceOf(WsException);
            expect(messagesService.saveMessage).not.toHaveBeenCalled();
            expect(emittedToRoom).toHaveLength(0);
            expect(notificationsService.createForUser).not.toHaveBeenCalled();
        });

        it('still broadcasts the message even if persistence fails', async () => {
            messagesService.saveMessage.mockRejectedValueOnce(new Error('db down'));
            await expect(gateway.handleMessage({ content: 'hello' }, connected())).resolves.toBeUndefined();
            expect(emittedToRoom).toHaveLength(1);
        });

        it('still broadcasts and acknowledges even if notification creation fails', async () => {
            notificationsService.createForUser.mockRejectedValueOnce(new Error('notifications db down'));
            const client = connected() as { emit: jest.Mock };
            await expect(gateway.handleMessage({ content: 'hello there' }, client as never)).resolves.toBeUndefined();
            expect(emittedToRoom).toHaveLength(1);
            expect(client.emit).toHaveBeenCalledWith('messageAcknowledged', expect.objectContaining({ content: 'hello there' }));
        });

        it('truncates a long message to 100 chars for the notification body', async () => {
            await gateway.handleMessage({ content: 'a'.repeat(150) }, connected());
            expect(notificationsService.createForUser).toHaveBeenCalledWith(15, 'New message', 'a'.repeat(100) + '…');
        });
    });

    describe('access changes', () => {
        const live = (data: Record<string, unknown>) => {
            const s = { data, disconnect: jest.fn() };
            liveSockets.push(s);
            return s;
        };

        it('drops the Direct chats a changed user is in, as sender or as peer, and no others', async () => {
            gateway.onModuleInit();
            const asSender = live({ callerId: 15, peerId: 9, chatRoomId: '9_15' });
            const asPeer = live({ callerId: 9, peerId: 15, chatRoomId: '9_15' });
            const unrelated = live({ callerId: 9, peerId: 20, chatRoomId: '9_20' });

            await notifier.notify(15);

            expect(asSender.disconnect).toHaveBeenCalledWith(true);
            expect(asPeer.disconnect).toHaveBeenCalledWith(true);
            expect(unrelated.disconnect).not.toHaveBeenCalled();
        });

        it('the sweep drops senders who are no longer Active users', async () => {
            callers.load.mockImplementation(async (id: number) => (id === 9 ? alice : null));
            const stillActive = live({ callerId: 9, peerId: 15 });
            const expired = live({ callerId: 15, peerId: 9 });

            await gateway.sweepInactiveSockets();

            expect(expired.disconnect).toHaveBeenCalledWith(true);
            expect(stillActive.disconnect).not.toHaveBeenCalled();
        });
    });
});
