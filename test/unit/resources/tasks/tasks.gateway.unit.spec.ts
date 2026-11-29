import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { WsException } from '@nestjs/websockets';
import { Role } from '@tslen-workhub/shared';
import { TasksEvents, TasksGateway } from '../../../../src/resources/tasks/gateway/tasks.gateway';
import { TasksService } from '../../../../src/resources/tasks/tasks.service';
import { CreateTaskDto } from '../../../../src/resources/tasks/dto/create-task.dto';
import { UpdateTaskDto } from '../../../../src/resources/tasks/dto/update-task.dto';
import { Tasks } from '../../../../src/resources/tasks/entities/task.entity';
import { mockedTask } from '../../../shared/task';
import { AuditLogWsInterceptor } from '../../../../src/common/interceptors/audit-log-ws.interceptor';
import { AuditLogBufferService } from '../../../../src/resources/audit-log/audit-log-buffer.service';
import { AuthGuard } from '../../../../src/resources/auth/guards/auth.guard';
import { UserAccessNotifier } from '../../../../src/common/access/user-access-notifier.service';
import { CallerService } from '../../../../src/common/access/caller.service';
import { SocketAuthenticator } from '../../../../src/common/access/socket-authenticator.service';
import { AccessEvaluator } from '../../../../src/common/access/access-evaluator.service';
import { Caller } from '../../../../src/common/access/access.types';
import { TaskProjectRepository } from '../../../../src/resources/task-project/task-project.repository';

type Emitter = { emit: jest.Mock };

function task (overrides: Partial<Tasks>): Tasks {
    return { taskUserAssignmentRelations: [], ...overrides } as unknown as Tasks;
}

/** A socket as handleConnection / handlers see it. */
function socket (overrides: Record<string, unknown> = {}) {
    return {
        handshake: { auth: {} as Record<string, unknown>, headers: {} },
        data: {} as Record<string, unknown>,
        join: jest.fn(),
        leave: jest.fn(),
        disconnect: jest.fn(),
        emit: jest.fn(),
        rooms: new Set<string>(),
        ...overrides,
    };
}

describe('TasksGateway', () => {
    let gateway: TasksGateway;
    let tasksService: {
        create: jest.Mock; update: jest.Mock; multiReordering: jest.Mock; delete: jest.Mock; findOneById: jest.Mock;
    };
    let callerService: { load: jest.Mock };
    let access: { authorize: jest.Mock };
    let projects: { findAccessibleProjectIds: jest.Mock; findAccessInfo: jest.Mock };
    let jwt: { verifyAsync: jest.Mock };
    let server: { emit: jest.Mock; to: jest.Mock; fetchSockets: jest.Mock };
    let roomEmitters: Map<string, Emitter>;
    const caller: Caller = { id: 12, role: Role.User, companyId: 1, email: 'user@example.com' };
    const client = () => socket({ data: { callerId: 12 }, user: { id: 12 } }) as never;

    /** Rooms the last `server.to(...)` call targeted, flattened. */
    const emittedTo = (event: string): string[][] => server.to.mock.calls
        .map((call, index) => ({ rooms: [call[0]].flat() as string[], emitter: server.to.mock.results[index].value as Emitter }))
        .filter(({ emitter }) => emitter.emit.mock.calls.some(([name]) => name === event))
        .map(({ rooms }) => rooms);

    beforeEach(async () => {
        const module: TestingModule = await Test.createTestingModule({
            providers: [
                TasksGateway,
                SocketAuthenticator,
                { provide: JwtService, useValue: { verifyAsync: jest.fn() } },
                { provide: ConfigService, useValue: { get: jest.fn(() => 'secret') } },
                {
                    provide: TasksService,
                    useValue: {
                        create: jest.fn(),
                        update: jest.fn(),
                        multiReordering: jest.fn(),
                        delete: jest.fn(),
                        findOneById: jest.fn(),
                    },
                },
                { provide: CallerService, useValue: { load: jest.fn() } },
                { provide: UserAccessNotifier, useValue: { onChange: jest.fn() } },
                { provide: AccessEvaluator, useValue: { authorize: jest.fn() } },
                {
                    provide: TaskProjectRepository,
                    useValue: { findAccessibleProjectIds: jest.fn(), findAccessInfo: jest.fn() },
                },
                // @UseInterceptors(AuditLogWsInterceptor) on TasksGateway makes Nest's
                // testing module construct a real enhancer instance even though these
                // tests call gateway methods directly and never go through the
                // interceptor chain - satisfy its one dependency with a stub.
                AuditLogWsInterceptor,
                { provide: AuditLogBufferService, useValue: { enqueue: jest.fn() } },
            ],
        }).compile();

        gateway = module.get(TasksGateway);
        tasksService = module.get(TasksService);
        callerService = module.get(CallerService);
        access = module.get(AccessEvaluator);
        projects = module.get(TaskProjectRepository);
        jwt = module.get(JwtService);
        callerService.load.mockResolvedValue(caller);
        access.authorize.mockResolvedValue({ companyId: 1, projectId: 3 });
        roomEmitters = new Map();
        server = {
            emit: jest.fn(),
            to: jest.fn((rooms: string | string[]) => {
                const emitter = { emit: jest.fn() };
                roomEmitters.set([rooms].flat().join(','), emitter);
                return emitter;
            }),
            fetchSockets: jest.fn(),
        };
        gateway.server = server as never;
    });

    afterEach(() => {
        expect(server.emit).not.toHaveBeenCalled();
    });

    describe('handleConnection', () => {
        it('disconnects a socket without a token and joins nothing', async () => {
            const s = socket();
            await gateway.handleConnection(s as never);
            expect(s.disconnect).toHaveBeenCalledWith(true);
            expect(s.join).not.toHaveBeenCalled();
            expect(jwt.verifyAsync).not.toHaveBeenCalled();
        });

        it('disconnects a socket whose token does not verify and joins nothing', async () => {
            jwt.verifyAsync.mockRejectedValue(new Error('invalid signature'));
            const s = socket({ handshake: { auth: { token: 'bad' }, headers: {} } });
            await gateway.handleConnection(s as never);
            expect(jwt.verifyAsync).toHaveBeenCalledWith('bad', { secret: 'secret' });
            expect(s.disconnect).toHaveBeenCalledWith(true);
            expect(s.join).not.toHaveBeenCalled();
        });

        it('disconnects when the token user is not an active caller', async () => {
            jwt.verifyAsync.mockResolvedValue({ user: { id: 12 } });
            callerService.load.mockResolvedValue(null);
            const s = socket({ handshake: { auth: { token: 'ok' }, headers: {} } });
            await gateway.handleConnection(s as never);
            expect(s.disconnect).toHaveBeenCalledWith(true);
            expect(s.join).not.toHaveBeenCalled();
            expect(s.data.callerId).toBeUndefined();
        });

        it('emits auth_error before disconnecting a socket without a valid token or active caller', async () => {
            const noToken = socket();
            await gateway.handleConnection(noToken as never);
            expect(noToken.emit).toHaveBeenCalledWith('auth_error', { reason: 'unauthorized' });

            jwt.verifyAsync.mockRejectedValue(new Error('invalid signature'));
            const bad = socket({ handshake: { auth: { token: 'bad' }, headers: {} } });
            await gateway.handleConnection(bad as never);
            expect(bad.emit).toHaveBeenCalledWith('auth_error', { reason: 'unauthorized' });
            expect(bad.disconnect).toHaveBeenCalledWith(true);

            jwt.verifyAsync.mockResolvedValue({ user: { id: 12 } });
            callerService.load.mockResolvedValue(null);
            const inactive = socket({ handshake: { auth: { token: 'ok' }, headers: {} } });
            await gateway.handleConnection(inactive as never);
            expect(inactive.emit).toHaveBeenCalledWith('auth_error', { reason: 'unauthorized' });
        });

        it('an infrastructure error disconnects, joins no rooms and emits connect_failed (not auth_error)', async () => {
            jwt.verifyAsync.mockResolvedValue({ user: { id: 12 } });
            projects.findAccessibleProjectIds.mockRejectedValue(new Error('connection terminated'));
            const s = socket({ handshake: { auth: { token: 'ok' }, headers: {} } });
            await gateway.handleConnection(s as never);
            expect(s.emit).toHaveBeenCalledWith('connect_failed', { reason: 'server_error' });
            expect(s.emit).not.toHaveBeenCalledWith('auth_error', expect.anything());
            expect(s.disconnect).toHaveBeenCalledWith(true);
            expect(s.join).not.toHaveBeenCalled();
            expect(s.data.callerId).toBeUndefined();
        });

        it('joins the accessible project rooms and the user room, storing only the caller id', async () => {
            jwt.verifyAsync.mockResolvedValue({ user: { id: 12 } });
            projects.findAccessibleProjectIds.mockResolvedValue([3, 5]);
            const s = socket({ handshake: { auth: { token: 'ok' }, headers: {} } });
            await gateway.handleConnection(s as never);
            expect(callerService.load).toHaveBeenCalledWith(12);
            expect(projects.findAccessibleProjectIds).toHaveBeenCalledWith(caller);
            expect(s.join).toHaveBeenCalledWith(['project:3', 'project:5', 'user:12']);
            expect(s.data).toEqual({ callerId: 12 });
            expect(s.disconnect).not.toHaveBeenCalled();
        });
    });

    describe('per-message caller', () => {
        it('refuses a message whose stored caller is no longer active, before anything is authorized or saved', async () => {
            callerService.load.mockResolvedValue(null);

            await expect(gateway.createTask(mockedTask, client())).rejects.toThrow(WsException);
            await expect(gateway.updateTask({ id: 1 } as UpdateTaskDto, client())).rejects.toThrow(WsException);
            await expect(gateway.multiReordering([mockedTask], client())).rejects.toThrow(WsException);
            await expect(gateway.deleteTask(1, client())).rejects.toThrow(WsException);
            expect(access.authorize).not.toHaveBeenCalled();
            expect(tasksService.create).not.toHaveBeenCalled();
            expect(tasksService.update).not.toHaveBeenCalled();
            expect(tasksService.multiReordering).not.toHaveBeenCalled();
            expect(tasksService.delete).not.toHaveBeenCalled();
        });

        it('loads the caller from the connection-level id', async () => {
            tasksService.create.mockResolvedValue(task({ id: 1, projectId: 3 }));
            await gateway.createTask(mockedTask, client());
            expect(callerService.load).toHaveBeenCalledWith(12);
        });
    });

    describe('createTask', () => {
        it('authorizes create on the body, then emits only to the task project room', async () => {
            const created = task({ id: 1, projectId: 3 });
            tasksService.create.mockResolvedValue(created);

            await gateway.createTask(mockedTask, client());

            expect(access.authorize).toHaveBeenCalledWith(caller, 'task', 'create', mockedTask);
            expect(tasksService.create).toHaveBeenCalledWith(mockedTask, caller);
            expect(emittedTo(TasksEvents.UPDATE)).toEqual([['project:3']]);
            expect(roomEmitters.get('project:3').emit).toHaveBeenCalledWith(TasksEvents.UPDATE, created);
        });

        it('emits a projectless task to its creator and assignees user rooms', async () => {
            const created = task({
                id: 1,
                projectId: null,
                createdBy: '12',
                taskUserAssignmentRelations: [{ userId: 20 }, { userId: 12 }] as never,
            });
            tasksService.create.mockResolvedValue(created);

            await gateway.createTask({ ...mockedTask, projectId: null }, client());

            expect(emittedTo(TasksEvents.UPDATE)).toEqual([['user:12', 'user:20']]);
        });

        it('maps a forbidden create to a 403 WsException and saves nothing', async () => {
            access.authorize.mockRejectedValue(new ForbiddenException());
            const error = await gateway.createTask(mockedTask, client()).catch((e) => e);
            expect(error).toBeInstanceOf(WsException);
            expect(error.getError()).toEqual({ status: 403, message: 'Forbidden' });
            expect(tasksService.create).not.toHaveBeenCalled();
            expect(server.to).not.toHaveBeenCalled();
        });

        it('maps an unknown/other-company project to a 404 WsException', async () => {
            access.authorize.mockRejectedValue(new NotFoundException());
            const error = await gateway.createTask(mockedTask, client()).catch((e) => e);
            expect(error).toBeInstanceOf(WsException);
            expect(error.getError()).toEqual({ status: 404, message: 'Not Found' });
        });
    });

    describe('updateTask', () => {
        it('authorizes write on the id and emits to the task project room', async () => {
            const updated = task({ id: 1, projectId: 3 });
            tasksService.update.mockResolvedValue(updated);
            const dto = { id: 1, title: 'Updated Task' } as UpdateTaskDto;

            await gateway.updateTask(dto, client());

            expect(access.authorize).toHaveBeenCalledWith(caller, 'task', 'write', 1);
            expect(tasksService.update).toHaveBeenCalledWith(1, dto, caller);
            expect(emittedTo(TasksEvents.UPDATE)).toEqual([['project:3']]);
        });

        it('sends the old project room only a DELETE removal signal, and the full task only to the new room', async () => {
            access.authorize.mockResolvedValue({ companyId: 1, projectId: 5 });
            const moved = task({ id: 1, projectId: 3, title: 'secret' });
            tasksService.update.mockResolvedValue(moved);

            await gateway.updateTask({ id: 1, projectId: 3 } as UpdateTaskDto, client());

            expect(emittedTo(TasksEvents.UPDATE)).toEqual([['project:3']]);
            expect(emittedTo(TasksEvents.DELETE)).toEqual([['project:5']]);
            expect(roomEmitters.get('project:5').emit.mock.calls).toEqual([[TasksEvents.DELETE, 1]]);
            expect(roomEmitters.get('project:3').emit.mock.calls).toEqual([[TasksEvents.UPDATE, moved]]);
        });

        it('a project task made projectless: DELETE to the old project room, full task to the creator/assignee rooms', async () => {
            access.authorize.mockResolvedValue({ companyId: 1, projectId: 5, projectless: false });
            const moved = task({
                id: 1, projectId: null, createdBy: '12', taskUserAssignmentRelations: [{ userId: 20 }] as never,
            });
            tasksService.update.mockResolvedValue(moved);

            await gateway.updateTask({ id: 1, projectId: null } as UpdateTaskDto, client());

            expect(roomEmitters.get('project:5').emit.mock.calls).toEqual([[TasksEvents.DELETE, 1]]);
            expect(roomEmitters.get('user:12,user:20').emit.mock.calls).toEqual([[TasksEvents.UPDATE, moved]]);
            // The removal goes out before the new payload, so a socket in both ends up with the task.
            expect(server.to.mock.calls.map(([rooms]) => rooms)).toEqual([['project:5'], ['user:12', 'user:20']]);
        });

        it('a projectless task moved into a project: DELETE to the user rooms first, full task only to the project room', async () => {
            access.authorize.mockResolvedValue({ companyId: 1, projectId: null, projectless: true });
            const moved = task({
                id: 1, projectId: 3, createdBy: '12', taskUserAssignmentRelations: [{ userId: 20 }] as never,
            });
            tasksService.update.mockResolvedValue(moved);

            await gateway.updateTask({ id: 1, projectId: 3 } as UpdateTaskDto, client());

            expect(roomEmitters.get('user:12,user:20').emit.mock.calls).toEqual([[TasksEvents.DELETE, 1]]);
            expect(roomEmitters.get('project:3').emit.mock.calls).toEqual([[TasksEvents.UPDATE, moved]]);
            expect(server.to.mock.calls.map(([rooms]) => rooms)).toEqual([['user:12', 'user:20'], ['project:3']]);
        });

        it('rejects a forbidden update without saving', async () => {
            access.authorize.mockRejectedValue(new ForbiddenException());
            await expect(gateway.updateTask({ id: 1 } as UpdateTaskDto, client())).rejects.toThrow(WsException);
            expect(tasksService.update).not.toHaveBeenCalled();
        });
    });

    describe('multiReordering', () => {
        it('rejects the whole batch when one item is forbidden, and saves nothing', async () => {
            const a = { ...mockedTask, id: 1 };
            const b = { ...mockedTask, id: 2 };
            access.authorize.mockImplementation(async (_c, _r, _a, id) => {
                if (id === 2) {
                    throw new ForbiddenException();
                }
                return { companyId: 1, projectId: 3 };
            });

            await expect(gateway.multiReordering([a, b], client())).rejects.toThrow(WsException);

            expect(access.authorize).toHaveBeenCalledWith(caller, 'task', 'write', 1);
            expect(access.authorize).toHaveBeenCalledWith(caller, 'task', 'write', 2);
            expect(tasksService.multiReordering).not.toHaveBeenCalled();
            expect(server.to).not.toHaveBeenCalled();
        });

        it('rejects a non-array body', async () => {
            await expect(gateway.multiReordering({} as never, client())).rejects.toThrow(WsException);
            expect(tasksService.multiReordering).not.toHaveBeenCalled();
        });

        it('broadcasts the reordered tasks grouped per project room', async () => {
            const items: CreateTaskDto[] = [{ ...mockedTask, id: 1 }, { ...mockedTask, id: 2 }, { ...mockedTask, id: 3 }];
            const t1 = task({ id: 1, projectId: 3 });
            const t2 = task({ id: 2, projectId: 5 });
            const t3 = task({ id: 3, projectId: 3 });
            tasksService.multiReordering.mockResolvedValue([t1, t2, t3]);

            await gateway.multiReordering(items, client());

            expect(tasksService.multiReordering).toHaveBeenCalledWith(items, caller);
            expect(roomEmitters.get('project:3').emit).toHaveBeenCalledWith(TasksEvents.MULTI_REORDERING, [t1, t3]);
            expect(roomEmitters.get('project:5').emit).toHaveBeenCalledWith(TasksEvents.MULTI_REORDERING, [t2]);
        });
    });

    describe('deleteTask', () => {
        it('loads the task, authorizes delete, deletes, and emits DELETE to its project room', async () => {
            tasksService.findOneById.mockResolvedValue(task({ id: 7, projectId: 3 }));

            await gateway.deleteTask(7, client());

            expect(tasksService.findOneById).toHaveBeenCalledWith(7, caller);
            expect(access.authorize).toHaveBeenCalledWith(caller, 'task', 'delete', 7);
            expect(tasksService.delete).toHaveBeenCalledWith(7);
            expect(roomEmitters.get('project:3').emit).toHaveBeenCalledWith(TasksEvents.DELETE, 7);
        });

        it('answers 404 for an unknown task without deleting', async () => {
            tasksService.findOneById.mockResolvedValue(null);
            const error = await gateway.deleteTask(7, client()).catch((e) => e);
            expect(error).toBeInstanceOf(WsException);
            expect(error.getError()).toEqual({ status: 404, message: 'Not Found' });
            expect(tasksService.delete).not.toHaveBeenCalled();
        });

        it('does not delete a task the caller may not delete', async () => {
            tasksService.findOneById.mockResolvedValue(task({ id: 7, projectId: 3 }));
            access.authorize.mockRejectedValue(new ForbiddenException());
            await expect(gateway.deleteTask(7, client())).rejects.toThrow(WsException);
            expect(tasksService.delete).not.toHaveBeenCalled();
            expect(server.to).not.toHaveBeenCalled();
        });
    });

    describe('broadcastToProject / broadcastTask', () => {
        it('broadcastToProject emits to that project room only', () => {
            gateway.broadcastToProject(9, TasksEvents.COMMENT_CREATED, { id: 1 });
            expect(server.to).toHaveBeenCalledWith(['project:9']);
            expect(roomEmitters.get('project:9').emit).toHaveBeenCalledWith(TasksEvents.COMMENT_CREATED, { id: 1 });
        });

        it('broadcastToTaskAudience sends a projectless payload to the creator and assignee rooms', () => {
            const t = task({ id: 1, projectId: null, createdBy: '4', taskUserAssignmentRelations: [{ userId: 6 }] as never });
            gateway.broadcastToTaskAudience(t, TasksEvents.COMMENT_CREATED, { id: 2 });
            expect(roomEmitters.get('user:4,user:6').emit).toHaveBeenCalledWith(TasksEvents.COMMENT_CREATED, { id: 2 });
        });

        it('emits nothing for a projectless task with no resolvable audience', () => {
            gateway.broadcastTask(TasksEvents.UPDATE, task({ id: 1, projectId: null, createdBy: 'legacy@example.com' }));
            expect(server.to).not.toHaveBeenCalled();
        });
    });

    describe('resyncUser (role / Company / active change)', () => {
        it('rebuilds the user\'s project rooms and leaves other users\' sockets alone', async () => {
            const mine = socket({ data: { callerId: 12 }, rooms: new Set(['sid', 'user:12', 'project:3', 'project:4']) });
            const other = socket({ data: { callerId: 13 }, rooms: new Set(['project:3']) });
            server.fetchSockets.mockResolvedValue([mine, other]);
            projects.findAccessibleProjectIds.mockResolvedValue([4, 5]);

            await gateway.resyncUser(12);

            expect(projects.findAccessibleProjectIds).toHaveBeenCalledWith(caller);
            expect(mine.leave).toHaveBeenCalledWith('project:3');
            expect(mine.leave).not.toHaveBeenCalledWith('project:4');
            expect(mine.leave).not.toHaveBeenCalledWith('user:12');
            expect(mine.join).toHaveBeenCalledWith('project:5');
            expect(mine.join).not.toHaveBeenCalledWith('project:4');
            expect(other.leave).not.toHaveBeenCalled();
            expect(other.join).not.toHaveBeenCalled();
        });

        it('disconnects every socket of a user who is now inactive', async () => {
            const a = socket({ data: { callerId: 12 } });
            const b = socket({ data: { callerId: 12 } });
            server.fetchSockets.mockResolvedValue([a, b]);
            callerService.load.mockResolvedValue(null);

            await gateway.resyncUser(12);

            expect(a.disconnect).toHaveBeenCalledWith(true);
            expect(b.disconnect).toHaveBeenCalledWith(true);
            expect(projects.findAccessibleProjectIds).not.toHaveBeenCalled();
        });

        it('does nothing when the user has no open socket', async () => {
            server.fetchSockets.mockResolvedValue([socket({ data: { callerId: 13 } })]);
            await gateway.resyncUser(12);
            expect(callerService.load).not.toHaveBeenCalled();
        });

        it('is wired to UserAccessNotifier on module init', async () => {
            const notifier = { onChange: jest.fn() };
            (gateway as unknown as { userAccessNotifier: unknown }).userAccessNotifier = notifier;
            gateway.onModuleInit();
            const listener = notifier.onChange.mock.calls[0][0];
            const resync = jest.spyOn(gateway, 'resyncUser').mockResolvedValue();
            await listener(12);
            expect(resync).toHaveBeenCalledWith(12);
        });
    });

    describe('sweepInactiveSockets (last day in Company passed, no event)', () => {
        it('loads each connected user once and disconnects only the inactive ones', async () => {
            const active = socket({ data: { callerId: 12 } });
            const goneA = socket({ data: { callerId: 13 } });
            const goneB = socket({ data: { callerId: 13 } });
            const anonymous = socket({ data: {} });
            server.fetchSockets.mockResolvedValue([active, goneA, goneB, anonymous]);
            callerService.load.mockImplementation(async (id: number) => (id === 12 ? caller : null));

            await gateway.sweepInactiveSockets();

            expect(callerService.load).toHaveBeenCalledTimes(2);
            expect(active.disconnect).not.toHaveBeenCalled();
            expect(goneA.disconnect).toHaveBeenCalledWith(true);
            expect(goneB.disconnect).toHaveBeenCalledWith(true);
            // Still mid-handshake: handleConnection admits or disconnects it itself.
            expect(anonymous.disconnect).not.toHaveBeenCalled();
        });
    });

    describe('resyncProjectRoom', () => {
        it('joins sockets that gained access and removes sockets that lost it', async () => {
            const member = socket({ data: { callerId: 12 } });
            const removed = socket({ data: { callerId: 13 }, rooms: new Set(['project:3']) });
            const keeps = socket({ data: { callerId: 14 }, rooms: new Set(['project:3']) });
            const unrelated = socket({ data: { callerId: 15 } });
            server.fetchSockets.mockResolvedValue([member, removed, keeps, unrelated]);
            const callers: Record<number, Caller> = {
                12: caller,
                13: { id: 13, role: Role.User, companyId: 1, email: 'b@example.com' },
                14: { id: 14, role: Role.Admin, companyId: 1, email: 'c@example.com' },
                15: { id: 15, role: Role.User, companyId: 2, email: 'd@example.com' },
            };
            callerService.load.mockImplementation(async (id: number) => callers[id] ?? null);
            projects.findAccessInfo.mockImplementation(async (_projectId: number, userId: number) => ({
                companyId: 1,
                isMember: userId === 12 || userId === 15,
                level: null,
            }));

            await gateway.resyncProjectRoom(3);

            expect(projects.findAccessInfo).toHaveBeenCalledWith(3, 12);
            expect(member.join).toHaveBeenCalledWith('project:3');
            expect(removed.leave).toHaveBeenCalledWith('project:3');
            expect(keeps.join).not.toHaveBeenCalled();
            expect(keeps.leave).not.toHaveBeenCalled();
            // A member row in another company never grants a cross-tenant room.
            expect(unrelated.join).not.toHaveBeenCalled();
        });

        it('lets a superadmin socket into any project room', async () => {
            const s = socket({ data: { callerId: 1 } });
            server.fetchSockets.mockResolvedValue([s]);
            callerService.load.mockResolvedValue({ id: 1, role: Role.Superadmin, companyId: null, email: 's@example.com' });
            projects.findAccessInfo.mockResolvedValue({ companyId: 1, isMember: false, level: null });

            await gateway.resyncProjectRoom(3);

            expect(s.join).toHaveBeenCalledWith('project:3');
        });

        it('disconnects a socket whose caller was deactivated', async () => {
            const s = socket({ data: { callerId: 12 }, rooms: new Set(['project:3']) });
            server.fetchSockets.mockResolvedValue([s]);
            callerService.load.mockResolvedValue(null);
            projects.findAccessInfo.mockResolvedValue({ companyId: 1, isMember: true, level: null });

            await gateway.resyncProjectRoom(3);

            expect(s.disconnect).toHaveBeenCalledWith(true);
            expect(s.join).not.toHaveBeenCalled();
        });

        it('removes every socket from the room of a project that no longer exists', async () => {
            const s = socket({ data: { callerId: 12 }, rooms: new Set(['project:3']) });
            server.fetchSockets.mockResolvedValue([s]);
            projects.findAccessInfo.mockResolvedValue(null);

            await gateway.resyncProjectRoom(3);

            expect(s.leave).toHaveBeenCalledWith('project:3');
        });
    });

    // Nest's global AuthGuard (APP_GUARD in AuthModule) only reaches HTTP
    // controllers, never @SubscribeMessage handlers - confirmed live: every
    // WS-originated task change reached the audit log with userId always
    // null, because AuthGuard never ran to populate client.user in the
    // first place (AuditLogWsInterceptor reading client.user was never the
    // problem). AuthGuard must be applied to this gateway explicitly so it
    // runs per-message like the HTTP case and sets client.user before
    // AuditLogWsInterceptor records the change.
    it('applies AuthGuard directly, since the global guard registration does not reach this gateway', () => {
        const guards = Reflect.getMetadata('__guards__', TasksGateway) ?? [];

        expect(guards).toContain(AuthGuard);
    });
});
