import {
    ConnectedSocket,
    MessageBody,
    OnGatewayConnection,
    SubscribeMessage,
    WebSocketGateway,
    WebSocketServer,
    WsException,
} from '@nestjs/websockets';

import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { TasksService } from '../tasks.service';
import { UpdateTaskDto } from '../dto/update-task.dto';
import { CreateTaskDto } from '../dto/create-task.dto';
import { Tasks } from '../entities/task.entity';
import { UsePipes } from '@nestjs/common/decorators/core/use-pipes.decorator';
import { ValidationPipe } from '@nestjs/common/pipes/validation.pipe';
import { ForbiddenException, NotFoundException, OnModuleInit, UseGuards, UseInterceptors } from '@nestjs/common';
import { Role } from '@tslen-workhub/shared';
import { AuditLogWsInterceptor } from '../../../common/interceptors/audit-log-ws.interceptor';
import { AuthGuard } from '../../auth/guards/auth.guard';
import { CallerService } from '../../../common/access/caller.service';
import { UserAccessNotifier } from '../../../common/access/user-access-notifier.service';
import { Interval } from '@nestjs/schedule';
import { AccessEvaluator } from '../../../common/access/access-evaluator.service';
import { AccessAction, Caller, Owner } from '../../../common/access/access.types';
import { isSuperadmin, sameTenant } from '../../../common/access/tenant.util';
import { TaskProjectRepository } from '../../task-project/task-project.repository';

/** The connection only keeps the caller's id; the caller itself is re-loaded per message. */
type TasksSocketData = { callerId?: number };
type TasksSocket = Socket & { data: TasksSocketData };
/** What `fetchSockets()` hands back (local or remote socket). */
type RoomSocket = {
    data: TasksSocketData;
    rooms: Set<string>;
    join(room: string): unknown;
    leave(room: string): unknown;
    disconnect(close?: boolean): unknown;
};

export const enum TasksEvents {
  UPDATE = 'update',
  CREATE = 'create',
  MULTI_REORDERING = 'multi-reordering',
  DELETE = 'delete',
  COMMENT_CREATED = 'comment-created',
}

export const projectRoom = (projectId: number): string => `project:${projectId}`;
export const userRoom = (userId: number): string => `user:${userId}`;

/** NotFound/Forbidden become a WsException with only the status (no detail); anything else is rethrown. */
function toWsException (error: unknown): unknown {
    if (error instanceof NotFoundException) {
        return new WsException({ status: 404, message: 'Not Found' });
    }
    if (error instanceof ForbiddenException) {
        return new WsException({ status: 403, message: 'Forbidden' });
    }
    return error;
}

/** Thrown inside handleConnection for a rejected token / inactive user, as opposed to an infrastructure failure. */
class HandshakeAuthError extends Error {}

// AuthGuard is registered globally (APP_GUARD in AuthModule), but Nest's
// global guards only reach HTTP controllers, not WebSocket
// @SubscribeMessage handlers - confirmed live (see this gateway's history):
// every WS-originated task change reached the DB with the audit log's
// userId always null, because AuthGuard never ran to set client.user in
// the first place, regardless of what AuditLogWsInterceptor reads.
// Applying it explicitly here makes it run per-message like the HTTP
// case, verifying the JWT the frontend already sends via the socket.io
// handshake's `auth.token` (see TaskWebSocketService) and setting
// client.user before AuditLogWsInterceptor records the change.
//
// Tenancy: a socket is only admitted with a valid token of an active user
// (handleConnection) and joins `project:<id>` for every project it can
// read plus `user:<id>`. Every event goes to the rooms of the task's
// project (or, projectless, its creator's and assignees' user rooms), never
// to every client, and every message is authorized against the task policy.
@UseGuards(AuthGuard)
@UseInterceptors(AuditLogWsInterceptor)
@WebSocketGateway({
    namespace: 'tasks',
    cors: {
        origin: '*',
    },
})
export class TasksGateway implements OnGatewayConnection, OnModuleInit {
  @WebSocketServer()
      server: Server;
  constructor (
      private tasksService: TasksService,
      private callerService: CallerService,
      private accessEvaluator: AccessEvaluator,
      private taskProjectRepository: TaskProjectRepository,
      private jwtService: JwtService,
      private configService: ConfigService,
      private userAccessNotifier: UserAccessNotifier,
  ) {}

  onModuleInit (): void {
      this.userAccessNotifier.onChange((userId) => this.resyncUser(userId));
  }

  /**
   * After a user's role, Company or active status changed: an inactive user
   * loses every socket; otherwise their project rooms are rebuilt from
   * scratch (same rule as the handshake). Other users' sockets are untouched.
   */
  async resyncUser (userId: number): Promise<void> {
      const sockets = ((await this.server.fetchSockets()) as unknown as RoomSocket[])
          .filter((socket) => socket.data?.callerId === userId);
      if (sockets.length === 0) {
          return;
      }
      const caller = await this.callerService.load(userId);
      if (!caller) {
          sockets.forEach((socket) => socket.disconnect(true));
          return;
      }
      const wanted = new Set((await this.taskProjectRepository.findAccessibleProjectIds(caller)).map(projectRoom));
      for (const socket of sockets) {
          for (const room of [...socket.rooms]) {
              if (room.startsWith('project:') && !wanted.has(room)) {
                  socket.leave(room);
              }
          }
          for (const room of wanted) {
              if (!socket.rooms.has(room)) {
                  socket.join(room);
              }
          }
      }
  }

  /**
   * A user also becomes inactive just by their last day in the Company
   * passing, with no change event, so connected sockets are re-checked
   * every 15 minutes. Sockets still in their handshake (no callerId yet)
   * are left to handleConnection.
   */
  @Interval(15 * 60 * 1000)
  async sweepInactiveSockets (): Promise<void> {
      const byUser = new Map<number, RoomSocket[]>();
      for (const socket of (await this.server.fetchSockets()) as unknown as RoomSocket[]) {
          const callerId = socket.data?.callerId;
          if (callerId === undefined) {
              continue;
          }
          byUser.set(callerId, [...(byUser.get(callerId) ?? []), socket]);
      }
      for (const [userId, sockets] of byUser) {
          if (!(await this.callerService.load(userId))) {
              sockets.forEach((socket) => socket.disconnect(true));
          }
      }
  }

  /**
   * Admits a socket only with a valid handshake `auth.token` of an active
   * user, then joins its project rooms and user room. Any failure
   * disconnects it without joining anything. A reason is emitted first so
   * the client can tell a rejected token (`auth_error`, retrying with the
   * same token is pointless) from an infrastructure failure
   * (`connect_failed`, worth retrying): socket.io-client never reconnects
   * by itself after a server-initiated disconnect.
   */
  async handleConnection (client: TasksSocket): Promise<void> {
      try {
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
          if (!caller) {
              throw new HandshakeAuthError();
          }
          const projectIds = await this.taskProjectRepository.findAccessibleProjectIds(caller);
          await client.join([...projectIds.map(projectRoom), userRoom(caller.id)]);
          client.data.callerId = caller.id;
      } catch (error) {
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

  /**
   * The message's caller, re-loaded from the DB by the connection's id so a
   * deactivated user is refused even with a still-valid token.
   */
  private async callerOf (client: TasksSocket): Promise<Caller> {
      const callerId = client?.data?.callerId;
      const caller = callerId === undefined ? null : await this.callerService.load(callerId);
      if (!caller) {
          throw new WsException('Unauthorized');
      }
      return caller;
  }

  private async authorize (
      caller: Caller,
      action: AccessAction,
      target: number | Record<string, unknown>,
  ): Promise<Owner & { projectId?: number | null }> {
      try {
          return await this.accessEvaluator.authorize(caller, 'task', action, target);
      } catch (error) {
          throw toWsException(error);
      }
  }

  /** Service-side 404/403 (sanitizer) get the same WsException shape as policy failures. */
  private async run<T> (work: () => Promise<T>): Promise<T> {
      try {
          return await work();
      } catch (error) {
          throw toWsException(error);
      }
  }

  @UsePipes(new ValidationPipe({ transform: true }))
  @SubscribeMessage(TasksEvents.CREATE)
  async createTask (@MessageBody() createTaskDto: CreateTaskDto, @ConnectedSocket() client: TasksSocket): Promise<void> {
      const caller = await this.callerOf(client);
      await this.authorize(caller, 'create', createTaskDto as unknown as Record<string, unknown>);
      const task = await this.run(() => this.tasksService.create(createTaskDto, caller));
      this.broadcastTask(TasksEvents.UPDATE, task);
      return undefined;
  }

  @UsePipes(new ValidationPipe({ transform: true }))
  @SubscribeMessage(TasksEvents.UPDATE)
  async updateTask (@MessageBody() updateTaskDto: UpdateTaskDto, @ConnectedSocket() client: TasksSocket): Promise<void> {
      const caller = await this.callerOf(client);
      const id = Number(updateTaskDto?.id);
      const before = await this.authorize(caller, 'write', id);
      const task = await this.run(() => this.tasksService.update(id, updateTaskDto, caller));
      // A task that changed audience (project -> project, project <->
      // projectless): the previous audience may no longer read it, so it
      // only gets a removal signal (DELETE id), never the task. The removal
      // goes out first, so a socket in both audiences ends up with the task.
      const oldProjectId = before?.projectId === undefined ? task?.projectId ?? null : before.projectId;
      const newProjectId = typeof task?.projectId === 'number' ? task.projectId : null;
      if (task && oldProjectId !== newProjectId) {
          const previousAudience = typeof oldProjectId === 'number'
              ? [projectRoom(oldProjectId)]
              : this.taskRooms({ ...task, projectId: null } as Tasks);
          this.emitTo(previousAudience, TasksEvents.DELETE, id);
      }
      this.emitTo(this.taskRooms(task), TasksEvents.UPDATE, task);
      return undefined;
  }

  @UsePipes(new ValidationPipe({ transform: true }))
  @SubscribeMessage(TasksEvents.MULTI_REORDERING)
  async multiReordering (@MessageBody() items: CreateTaskDto[], @ConnectedSocket() client: TasksSocket): Promise<void> {
      const caller = await this.callerOf(client);
      if (!Array.isArray(items)) {
          throw new WsException({ status: 400, message: 'body must be an array of tasks' });
      }
      // Every item is authorized before anything is written: one forbidden
      // task rejects the whole batch.
      for (const item of items) {
          await this.authorize(caller, 'write', Number(item?.id));
      }
      const tasks = await this.run(() => this.tasksService.multiReordering(items, caller));
      this.broadcastPerAudience(TasksEvents.MULTI_REORDERING, tasks);
      return undefined;
  }

  @UsePipes(new ValidationPipe({ transform: true }))
  @SubscribeMessage(TasksEvents.DELETE)
  async deleteTask (@MessageBody() rawId: number, @ConnectedSocket() client: TasksSocket): Promise<void> {
      const caller = await this.callerOf(client);
      const id = Number(rawId);
      // Loaded first: after the delete its project (the broadcast room) is gone.
      const task = Number.isInteger(id) && id > 0 ? await this.tasksService.findOneById(id, caller) : null;
      if (!task) {
          throw toWsException(new NotFoundException());
      }
      await this.authorize(caller, 'delete', id);
      await this.run(() => this.tasksService.delete(id));
      this.emitTo(this.taskRooms(task), TasksEvents.DELETE, id);
      return undefined;
  }

  /** The task itself to everyone who can see it. */
  broadcastTask (event: TasksEvents, task: Tasks): void {
      this.broadcastToTaskAudience(task, event, task);
  }

  broadcastToProject (projectId: number, event: TasksEvents, payload: unknown): void {
      this.emitTo([projectRoom(projectId)], event, payload);
  }

  /** Any payload about a task, to its project room or (projectless) its creator's and assignees' rooms. */
  broadcastToTaskAudience (task: Tasks, event: TasksEvents, payload: unknown): void {
      this.emitTo(this.taskRooms(task), event, payload);
  }

  /**
   * Re-checks every connected socket's access to the project and joins or
   * leaves `project:<id>` accordingly (after members changed or the project
   * was created). Same rule as findAccessibleProjectIds.
   */
  async resyncProjectRoom (projectId: number): Promise<void> {
      const room = projectRoom(projectId);
      const sockets = (await this.server.fetchSockets()) as unknown as RoomSocket[];
      for (const socket of sockets) {
          const callerId = socket.data?.callerId;
          if (callerId === undefined) {
              continue;
          }
          const caller = await this.callerService.load(callerId);
          if (!caller) {
              socket.disconnect(true);
              continue;
          }
          const allowed = await this.canSeeProject(caller, projectId);
          const inRoom = socket.rooms.has(room);
          if (allowed && !inRoom) {
              socket.join(room);
          } else if (!allowed && inRoom) {
              socket.leave(room);
          }
      }
  }

  private async canSeeProject (caller: Caller, projectId: number): Promise<boolean> {
      const info = await this.taskProjectRepository.findAccessInfo(projectId, caller.id);
      if (!info) {
          return false;
      }
      if (isSuperadmin(caller)) {
          return true;
      }
      return sameTenant(caller, info) && (caller.role === Role.Admin || info.isMember);
  }

  /** Groups tasks by audience so each room only receives its own tasks. */
  private broadcastPerAudience (event: TasksEvents, tasks: Tasks[]): void {
      const groups = new Map<string, { rooms: string[]; tasks: Tasks[] }>();
      for (const task of tasks ?? []) {
          const rooms = this.taskRooms(task);
          const key = rooms.join(',');
          const group = groups.get(key) ?? { rooms, tasks: [] };
          group.tasks.push(task);
          groups.set(key, group);
      }
      for (const { rooms, tasks: group } of groups.values()) {
          this.emitTo(rooms, event, group);
      }
  }

  private taskRooms (task: Tasks | null | undefined): string[] {
      if (!task) {
          return [];
      }
      if (typeof task.projectId === 'number') {
          return [projectRoom(task.projectId)];
      }
      const userIds = new Set<number>();
      const creatorId = Number(task.createdBy);
      if (task.createdBy !== null && Number.isInteger(creatorId) && creatorId > 0) {
          userIds.add(creatorId);
      }
      for (const relation of task.taskUserAssignmentRelations ?? []) {
          if (Number.isInteger(relation?.userId) && relation.userId > 0) {
              userIds.add(relation.userId);
          }
      }
      return [...userIds].map(userRoom);
  }

  private emitTo (rooms: string[], event: TasksEvents, payload: unknown): void {
      if (rooms.length === 0) {
          return;
      }
      this.server.to(rooms).emit(event, payload);
  }
}
