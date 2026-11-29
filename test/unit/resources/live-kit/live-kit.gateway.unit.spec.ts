import { Role } from '@tslen-workhub/shared';
import { LiveKitGateway, LiveKitEvents } from '../../../../src/resources/live-kit/gateway/live-kit.gateway';
import {
    HandshakeAuthError,
    SocketAuthenticator,
} from '../../../../src/common/access/socket-authenticator.service';
import { Caller } from '../../../../src/common/access/access.types';
import { CallerService } from '../../../../src/common/access/caller.service';
import { UsersRepository } from '../../../../src/resources/users/users.repository';
import { CallRegistry } from '../../../../src/resources/live-kit/call-registry.service';
import { WsException } from '@nestjs/websockets';
import { UserAccessNotifier } from '../../../../src/common/access/user-access-notifier.service';

describe('LiveKitGateway', () => {
    const alice: Caller = { id: 7, role: Role.User, companyId: 1, email: 'alice@example.com' };
    const bob: Caller = { id: 8, role: Role.User, companyId: 1, email: 'bob@example.com' };
    const outsider: Caller = { id: 40, role: Role.User, companyId: 2, email: 'outsider@example.com' };

    let gateway: LiveKitGateway;
    let authenticator: { authenticate: jest.Mock; reject: jest.Mock };
    let callers: Map<number, Caller>;
    let registry: CallRegistry;
    let notifier: UserAccessNotifier;
    let liveSockets: { data: Record<string, unknown>; disconnect: jest.Mock }[];
    let emitted: { room: string; event: string; payload: unknown }[];
    let nextSocketId: number;

    beforeEach(() => {
        authenticator = { authenticate: jest.fn(), reject: jest.fn() };
        callers = new Map([[alice.id, alice], [bob.id, bob], [outsider.id, outsider]]);
        const callerService = { load: jest.fn(async (id: number) => callers.get(id) ?? null) };
        const users = {
            findOneByCondition: jest.fn(async ({ where }: { where: { id: number } }) => (
                callers.has(where.id) ? { id: where.id, firstName: `First${where.id}`, lastName: `Last${where.id}`, avatar: `img-${where.id}` } : null
            )),
        };
        registry = new CallRegistry();
        gateway = new LiveKitGateway(
            authenticator as unknown as SocketAuthenticator,
            callerService as unknown as CallerService,
            users as unknown as UsersRepository,
            registry,
            notifier = new UserAccessNotifier(),
        );
        liveSockets = [];
        emitted = [];
        nextSocketId = 1;
        gateway.server = {
            fetchSockets: jest.fn(async () => liveSockets),
            to: (room: string) => ({
                emit: (event: string, payload: unknown) => emitted.push({ room, event, payload }),
            }),
        } as never;
    });

    function handshakeSocket (auth: Record<string, unknown> = { token: 't' }) {
        return {
            id: `sock-${nextSocketId++}`,
            handshake: { auth, query: {}, headers: {} },
            data: {} as Record<string, unknown>,
            connected: true,
            join: jest.fn(),
            emit: jest.fn(),
            disconnect: jest.fn(),
        };
    }

    async function connect (caller: Caller) {
        authenticator.authenticate.mockResolvedValueOnce(caller);
        const s = handshakeSocket();
        await gateway.handleConnection(s as never);
        return s;
    }

    const presenceSentTo = (room: string): number[][] => emitted
        .filter((e) => e.room === room && e.event === LiveKitEvents.ONLINE_USERS)
        .map((e) => (JSON.parse(e.payload as string) as { users: number[] }).users);

    describe('handleConnection', () => {
        it('requires a Company and joins only the caller\'s user and Company rooms', async () => {
            const s = await connect(alice);
            expect(authenticator.authenticate).toHaveBeenCalledWith(s, { requireCompany: true });
            expect(s.join).toHaveBeenCalledWith(['user:7', 'company:1']);
            expect(s.data).toEqual({ callerId: 7, companyId: 1 });
        });

        it('passes a refused handshake to reject and tracks nothing', async () => {
            const error = new HandshakeAuthError();
            authenticator.authenticate.mockRejectedValueOnce(error);
            const s = handshakeSocket({});
            await gateway.handleConnection(s as never);
            expect(authenticator.reject).toHaveBeenCalledWith(s, error);
            expect(s.join).not.toHaveBeenCalled();
            expect(gateway.isOnline(7)).toBe(false);
            expect(emitted).toHaveLength(0);
        });
    });

    describe('handshake race', () => {
        it('does not mark a socket online that disconnected while its handshake was being checked', async () => {
            const s = handshakeSocket();
            authenticator.authenticate.mockImplementationOnce(async () => {
                s.connected = false;
                gateway.handleDisconnect(s as never);
                return alice;
            });

            await gateway.handleConnection(s as never);

            expect(gateway.isOnline(7)).toBe(false);
            expect(presenceSentTo('company:1')).toEqual([]);
        });
    });

    describe('presence', () => {
        it('sends online users only to the Company\'s room, listing only that Company\'s users', async () => {
            await connect(alice);
            await connect(outsider);
            await connect(bob);

            expect(presenceSentTo('company:1').at(-1)?.sort()).toEqual([7, 8]);
            expect(presenceSentTo('company:2').every((users) => users.every((id) => id === 40))).toBe(true);
            expect(presenceSentTo('company:1').every((users) => !users.includes(40))).toBe(true);
        });

        it('keeps a user online until their last tab disconnects', async () => {
            const tab1 = await connect(alice);
            const tab2 = await connect(alice);

            gateway.handleDisconnect(tab1 as never);
            expect(gateway.isOnline(7)).toBe(true);

            gateway.handleDisconnect(tab2 as never);
            expect(gateway.isOnline(7)).toBe(false);
            expect(presenceSentTo('company:1').at(-1)).toEqual([]);
        });

        it('ignores the disconnect of a socket that never finished the handshake', () => {
            expect(() => gateway.handleDisconnect(handshakeSocket() as never)).not.toThrow();
            expect(emitted).toHaveLength(0);
        });

        it('register ignores any userId in the body and only re-sends the caller\'s own Company presence', async () => {
            const s = await connect(alice);
            emitted = [];

            await gateway.register({ userId: 40 } as never, s as never);

            expect(gateway.isOnline(40)).toBe(false);
            expect(s.emit).toHaveBeenCalledWith(LiveKitEvents.ONLINE_USERS, JSON.stringify({ users: [7] }));
        });
    });

    describe('notifyUser', () => {
        it('emits to the target user\'s own room (every tab), nowhere else', () => {
            gateway.notifyUser(7, { id: 1, title: 'New message' });
            expect(emitted).toEqual([{ room: 'user:7', event: LiveKitEvents.NOTIFICATION, payload: { id: 1, title: 'New message' } }]);
        });

        it('coerces a string user id', () => {
            gateway.notifyUser('7' as unknown as number, { id: 1 });
            expect(emitted[0].room).toBe('user:7');
        });
    });

    describe('Calls', () => {
        const sentTo = (room: string, event: string) => emitted.filter((e) => e.room === room && e.event === event).map((e) => e.payload);

        it('incoming_call rings an online callee of the same Company with the server\'s caller details, ignoring spoofed ones', async () => {
            const aliceSocket = await connect(alice);
            await connect(bob);

            const ack = await gateway.incoming(
                { calleeId: 8, callerId: 40, callerName: 'CEO', img: 'evil' } as never,
                aliceSocket as never,
            );

            expect(sentTo('user:8', LiveKitEvents.INCOMING_CALL)).toEqual([{
                inviteId: ack.inviteId,
                callerId: 7,
                callerName: 'First7',
                callerLastName: 'Last7',
                calleeId: 8,
                img: 'img-7',
            }]);
        });

        it.each([
            ['of another Company', 40, true],
            ['who is offline', 8, false],
            ['who is unknown', 999, false],
            ['who is the caller', 7, false],
        ])('incoming_call to a callee %s is refused the same way (ack without an invite) and rings no one', async (_label, calleeId, connectCallee) => {
            const aliceSocket = await connect(alice);
            if (connectCallee) {
                await connect(outsider);
            }
            emitted = [];
            await expect(gateway.incoming({ calleeId } as never, aliceSocket as never)).resolves.toEqual({ inviteId: null });
            expect(emitted.filter((e) => e.event === LiveKitEvents.INCOMING_CALL)).toHaveLength(0);
        });

        it('incoming_call from a caller deactivated after connecting is refused', async () => {
            const aliceSocket = await connect(alice);
            await connect(bob);
            callers.delete(alice.id);
            await expect(gateway.incoming({ calleeId: 8 } as never, aliceSocket as never)).rejects.toBeInstanceOf(WsException);
        });

        it('call_accepted by the callee sends the same server-made room to both participants', async () => {
            const aliceSocket = await connect(alice);
            const bobSocket = await connect(bob);
            const { inviteId } = await gateway.incoming({ calleeId: 8 } as never, aliceSocket as never);

            await gateway.accept({ inviteId } as never, bobSocket as never);

            const [toAlice] = sentTo('user:7', LiveKitEvents.CALL_ACCEPTED) as { roomName: string }[];
            const [toBob] = sentTo('user:8', LiveKitEvents.CALL_ACCEPTED) as { roomName: string }[];
            expect(toAlice).toEqual({ inviteId, roomName: expect.stringMatching(/^call-/), callerId: 7, calleeId: 8 });
            expect(toBob).toEqual(toAlice);
            expect(registry.canMint(toAlice.roomName, 7)).toBe(true);
        });

        it('call_accepted by anyone but the callee is refused', async () => {
            const aliceSocket = await connect(alice);
            await connect(bob);
            const { inviteId } = await gateway.incoming({ calleeId: 8 } as never, aliceSocket as never);

            await expect(gateway.accept({ inviteId } as never, aliceSocket as never)).rejects.toBeInstanceOf(WsException);
            const outsiderSocket = await connect(outsider);
            await expect(gateway.accept({ inviteId } as never, outsiderSocket as never)).rejects.toBeInstanceOf(WsException);
            expect(emitted.filter((e) => e.event === LiveKitEvents.CALL_ACCEPTED)).toHaveLength(0);
        });

        it('call_rejected by either participant (reject or cancel) tells every tab of both', async () => {
            const aliceSocket = await connect(alice);
            const bobSocket = await connect(bob);

            const first = await gateway.incoming({ calleeId: 8 } as never, aliceSocket as never);
            await gateway.reject({ inviteId: first.inviteId } as never, bobSocket as never);
            expect(sentTo('user:7', LiveKitEvents.CALL_REJECTED)).toEqual([{ inviteId: first.inviteId, callerId: 7, calleeId: 8 }]);
            expect(sentTo('user:8', LiveKitEvents.CALL_REJECTED)).toEqual([{ inviteId: first.inviteId, callerId: 7, calleeId: 8 }]);
            emitted = [];

            const second = await gateway.incoming({ calleeId: 8 } as never, aliceSocket as never);
            await gateway.reject({ inviteId: second.inviteId } as never, aliceSocket as never);
            expect(sentTo('user:8', LiveKitEvents.CALL_REJECTED)).toEqual([{ inviteId: second.inviteId, callerId: 7, calleeId: 8 }]);
            expect(sentTo('user:7', LiveKitEvents.CALL_REJECTED)).toEqual([{ inviteId: second.inviteId, callerId: 7, calleeId: 8 }]);
        });

        it('call_rejected by a third user is refused', async () => {
            const aliceSocket = await connect(alice);
            await connect(bob);
            const { inviteId } = await gateway.incoming({ calleeId: 8 } as never, aliceSocket as never);
            const outsiderSocket = await connect(outsider);
            await expect(gateway.reject({ inviteId } as never, outsiderSocket as never)).rejects.toBeInstanceOf(WsException);
        });
    });

    describe('access changes', () => {
        const live = (data: Record<string, unknown>) => {
            const s = { data, disconnect: jest.fn() };
            liveSockets.push(s);
            return s;
        };

        it('drops only the changed user\'s sockets', async () => {
            gateway.onModuleInit();
            const changed = live({ callerId: 8, companyId: 1 });
            const other = live({ callerId: 7, companyId: 1 });

            await notifier.notify(8);

            expect(changed.disconnect).toHaveBeenCalledWith(true);
            expect(other.disconnect).not.toHaveBeenCalled();
        });

        it('the sweep drops users who are no longer Active users', async () => {
            callers.delete(bob.id);
            const expired = live({ callerId: 8, companyId: 1 });
            const active = live({ callerId: 7, companyId: 1 });

            await gateway.sweepInactiveSockets();

            expect(expired.disconnect).toHaveBeenCalledWith(true);
            expect(active.disconnect).not.toHaveBeenCalled();
        });
    });
});
