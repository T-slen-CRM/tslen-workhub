import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Role } from '@tslen-workhub/shared';
import { io, Socket } from 'socket.io-client';
import { LiveKitGateway, LiveKitEvents } from '../../src/resources/live-kit/gateway/live-kit.gateway';
import { SocketAuthenticator } from '../../src/common/access/socket-authenticator.service';
import { CallerService } from '../../src/common/access/caller.service';
import { Caller } from '../../src/common/access/access.types';
import { UsersRepository } from '../../src/resources/users/users.repository';
import { CallRegistry } from '../../src/resources/live-kit/call-registry.service';
import { UserAccessNotifier } from '../../src/common/access/user-access-notifier.service';

const PORT = 3010;

/** Users by id; the fake JWT for user N is the string `token-N`. */
const callers = new Map<number, Caller>([
    [1, { id: 1, role: Role.User, companyId: 1, email: 'one@example.com' }],
    [2, { id: 2, role: Role.User, companyId: 1, email: 'two@example.com' }],
    [3, { id: 3, role: Role.User, companyId: 2, email: 'three@example.com' }],
]);

describe('LiveKitGateway (e2e)', () => {
    let app: INestApplication;
    let gateway: LiveKitGateway;
    const sockets: Socket[] = [];

    beforeAll(async () => {
        const moduleFixture: TestingModule = await Test.createTestingModule({
            providers: [
                LiveKitGateway,
                SocketAuthenticator,
                CallRegistry,
                UserAccessNotifier,
                {
                    provide: UsersRepository,
                    useValue: {
                        findOneByCondition: jest.fn(async ({ where }: { where: { id: number } }) => (
                            { id: where.id, firstName: `First${where.id}`, lastName: `Last${where.id}`, avatar: null }
                        )),
                    },
                },
                {
                    provide: JwtService,
                    useValue: {
                        verifyAsync: jest.fn(async (token: string) => {
                            const match = /^token-(\d+)$/.exec(token);
                            if (!match) {
                                throw new Error('invalid signature');
                            }
                            return { user: { id: Number(match[1]) } };
                        }),
                    },
                },
                { provide: ConfigService, useValue: { get: jest.fn().mockReturnValue('secret') } },
                { provide: CallerService, useValue: { load: jest.fn(async (id: number) => callers.get(id) ?? null) } },
            ],
        }).compile();

        app = moduleFixture.createNestApplication();
        await app.init();
        await app.listen(PORT);
        gateway = app.get(LiveKitGateway);
    });

    afterEach(() => {
        sockets.splice(0).forEach((s) => s.connected && s.disconnect());
    });

    afterAll(async () => {
        await app.close();
    });

    const connect = (auth: Record<string, unknown>, query: Record<string, string> = {}): Socket => {
        const s = io(`http://localhost:${PORT}/live-kit`, { transports: ['websocket'], forceNew: true, auth, query });
        sockets.push(s);
        return s;
    };

    /** Resolves with the first online_users list that satisfies `until`. */
    const presence = (s: Socket, until: (users: number[]) => boolean): Promise<number[]> => new Promise((resolve) => {
        const handler = (msg: string) => {
            const { users } = JSON.parse(msg) as { users: number[] };
            if (until(users)) {
                s.off(LiveKitEvents.ONLINE_USERS, handler);
                resolve(users);
            }
        };
        s.on(LiveKitEvents.ONLINE_USERS, handler);
    });

    it('refuses a socket without a valid token with auth_error, even if it names a user in the query', async () => {
        const s = connect({}, { userId: '1' });
        await expect(new Promise((resolve) => s.on('auth_error', resolve))).resolves.toEqual({ reason: 'unauthorized' });
        expect(gateway.isOnline(1)).toBe(false);
    });

    it('sends each Company only its own online users', async () => {
        const one = connect({ token: 'token-1' });
        const two = connect({ token: 'token-2' });
        const three = connect({ token: 'token-3' });

        const [seenByOne, seenByThree] = await Promise.all([
            presence(one, (users) => users.includes(1) && users.includes(2)),
            presence(three, (users) => users.includes(3)),
        ]);

        expect(seenByOne.sort()).toEqual([1, 2]);
        expect(seenByThree).toEqual([3]);
        expect(two.connected).toBe(true);
    });

    it('delivers a notification to every tab of that user and to no one else', async () => {
        const tabA = connect({ token: 'token-1' });
        const tabB = connect({ token: 'token-1' });
        const other = connect({ token: 'token-2' });
        const bothOnline = (users: number[]) => users.includes(1) && users.includes(2);
        await Promise.all([presence(tabA, bothOnline), presence(tabB, bothOnline), presence(other, bothOnline)]);

        const otherGot = jest.fn();
        other.on(LiveKitEvents.NOTIFICATION, otherGot);
        const received = Promise.all([tabA, tabB].map((s) => new Promise((resolve) => s.on(LiveKitEvents.NOTIFICATION, resolve))));

        gateway.notifyUser(1, { id: 5, title: 'New message' });

        await expect(received).resolves.toEqual([{ id: 5, title: 'New message' }, { id: 5, title: 'New message' }]);
        await new Promise((resolve) => setTimeout(resolve, 100));
        expect(otherGot).not.toHaveBeenCalled();
    });

    it('rings, accepts and hands both participants the same Call room', async () => {
        const caller = connect({ token: 'token-1' });
        const callee = connect({ token: 'token-2' });
        await Promise.all([
            presence(caller, (users) => users.includes(1) && users.includes(2)),
            presence(callee, (users) => users.includes(1) && users.includes(2)),
        ]);

        const ringing = new Promise<{ inviteId: string; callerName: string }>((resolve) => callee.on(LiveKitEvents.INCOMING_CALL, resolve));
        const ack = await caller.emitWithAck(LiveKitEvents.INCOMING_CALL, { calleeId: 2, callerName: 'Spoofed' });
        const invite = await ringing;
        expect(invite).toEqual(expect.objectContaining({ inviteId: ack.inviteId, callerName: 'First1' }));

        const accepted = Promise.all([caller, callee].map((s) => new Promise<{ roomName: string }>((resolve) => s.on(LiveKitEvents.CALL_ACCEPTED, resolve))));
        callee.emit(LiveKitEvents.CALL_ACCEPTED, { inviteId: invite.inviteId });
        const [toCaller, toCallee] = await accepted;

        expect(toCaller.roomName).toMatch(/^call-/);
        expect(toCallee).toEqual(toCaller);
    });

    it('refuses a Call to a user of another Company and rings no one', async () => {
        const caller = connect({ token: 'token-1' });
        const outsider = connect({ token: 'token-3' });
        await Promise.all([presence(outsider, (users) => users.includes(3)), presence(caller, (users) => users.includes(1))]);

        const rang = jest.fn();
        outsider.on(LiveKitEvents.INCOMING_CALL, rang);

        await expect(caller.emitWithAck(LiveKitEvents.INCOMING_CALL, { calleeId: 3 })).resolves.toEqual({ inviteId: null });
        await new Promise((resolve) => setTimeout(resolve, 100));
        expect(rang).not.toHaveBeenCalled();
    });
});
