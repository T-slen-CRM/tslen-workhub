import {
    WebSocketGateway,
    SubscribeMessage,
    MessageBody,
    WebSocketServer,
    ConnectedSocket,
    OnGatewayConnection,
    OnGatewayDisconnect,
    WsException,
} from '@nestjs/websockets';
import { Logger, OnModuleInit, UsePipes, ValidationPipe } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { Server, Socket } from 'socket.io';
import { MessagesService } from '../messages/messages.service';
import { NotificationsService } from '../notifications/notifications.service';
import { LiveKitGateway } from '../live-kit/gateway/live-kit.gateway';
import { ChatMessage } from '@tslen-workhub/shared';
import { HandshakeAuthError, SocketAuthenticator } from '../../common/access/socket-authenticator.service';
import { CallerService } from '../../common/access/caller.service';
import { Caller } from '../../common/access/access.types';
import { UsersRepository } from '../users/users.repository';
import { Users } from '../users/entities/users.entity';
import { isUserActive } from '../users/utils/active-user-condition.util';
import { SendChatMessageDto } from './dto/send-chat-message.dto';
import { UserAccessNotifier } from '../../common/access/user-access-notifier.service';
import { disconnectInactiveSockets, disconnectSocketsWhere } from '../../common/access/socket-access';

/** The Direct chat room of two users: the same name whichever of them asks, smaller id first. */
export const directChatRoom = (a: number, b: number): string => `${Math.min(a, b)}_${Math.max(a, b)}`;

/** Set by handleConnection only; never taken from the client. */
type ChatSocketData = { callerId?: number; peerId?: number; chatRoomId?: string };
type ChatSocket = Socket & { data: ChatSocketData };
type PeerRow = Pick<Users, 'id' | 'companyId' | 'isActive' | 'lastDayInCompany'>;

// One socket per open Direct chat. The caller comes from the handshake's
// `auth.token`, the peer from `auth.peerId`, and the server builds the room
// from the two, so a client can neither pick another user's identity nor
// another pair's room. The peer must be in the caller's Company; one who is
// no longer an Active user can still be opened (history stays readable) but
// can't be sent to.
@WebSocketGateway({
    namespace: 'chat',
    cors: {
        origin: '*', // Allow all origins for simplicity, restrict in production
    },
})
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit {
  @WebSocketServer() server: Server;
  private readonly logger = new Logger(ChatGateway.name);

  constructor (
    private readonly messagesService: MessagesService,
    private readonly notificationsService: NotificationsService,
    private readonly liveKitGateway: LiveKitGateway,
    private readonly socketAuthenticator: SocketAuthenticator,
    private readonly callerService: CallerService,
    private readonly usersRepository: UsersRepository,
    private readonly userAccessNotifier: UserAccessNotifier,
  ) {}

  /**
   * A user's role, Company or active status changed: drop every Direct chat
   * socket they are in, as sender or as peer. Clients reconnect and the
   * handshake re-checks both users from scratch.
   */
  onModuleInit (): void {
      this.userAccessNotifier.onChange((userId) => disconnectSocketsWhere(
          this.server,
          (data) => data.callerId === userId || data.peerId === userId,
      ));
  }

  /** A last day in the Company passing fires no event, so connected senders are re-checked every 15 minutes. */
  @Interval(15 * 60 * 1000)
  async sweepInactiveSockets (): Promise<void> {
      await disconnectInactiveSockets(this.server, this.callerService);
  }

  async handleConnection (@ConnectedSocket() client: ChatSocket) {
      let chatRoomId: string;
      try {
          const caller = await this.socketAuthenticator.authenticate(client, { requireCompany: true });
          const peerId = Number(client.handshake?.auth?.['peerId']);
          if (!Number.isInteger(peerId) || peerId === caller.id) {
              throw new HandshakeAuthError();
          }
          const peer = await this.loadPeer(peerId);
          // Unknown and other-Company peers are refused identically (no id probing).
          if (!peer || peer.companyId !== caller.companyId) {
              throw new HandshakeAuthError();
          }
          chatRoomId = directChatRoom(caller.id, peerId);
          await client.join(chatRoomId);
          client.data = { callerId: caller.id, peerId, chatRoomId };
      } catch (error) {
          this.socketAuthenticator.reject(client, error);
          return;
      }
      this.logger.log(`Client ${client.data.callerId} (${client.id}) joined room: ${chatRoomId}`);

      // Send recent chat history to the newly connected client
      try {
          const history = await this.messagesService.findMessagesByRoom(chatRoomId, 50); // Load last 50 messages
          client.emit('chatHistory', history);
      } catch (error) {
          this.logger.error(`Error loading chat history for room ${chatRoomId}: ${error.message}`);
      }

      client.to(chatRoomId).emit('userJoined', { userId: client.data.callerId, socketId: client.id });
  }

  handleDisconnect (@ConnectedSocket() client: Socket) {
      this.logger.log(`Client disconnected: ${client.id}`);
      // Notify others in the room (optional)
      if (client.data.chatRoomId) {
          client.to(client.data.chatRoomId).emit('userLeft', { userId: client.data.callerId, socketId: client.id });
      }
  }

  @UsePipes(new ValidationPipe({ transform: true }))
  @SubscribeMessage('sendMessage')
  async handleMessage (
    @MessageBody() data: SendChatMessageDto,
    @ConnectedSocket() client: ChatSocket,
  ): Promise<void> {
      const { content } = data;
      const { caller, peerId, chatRoomId } = await this.senderOf(client);
      const senderId = String(caller.id);
      const timestamp = new Date();

      const message: ChatMessage = { senderId, chatRoomId, content, timestamp: timestamp.toISOString() };

      // Broadcast straight to everyone in the room. A single backend instance
      // serves every socket, so there's no other process to fan this out to
      // via Redis pub/sub.
      this.server.to(chatRoomId).emit('message', message);

      // Persist directly; a failed save shouldn't stop the message being
      // delivered in real time.
      try {
          await this.messagesService.saveMessage({ senderId, chatRoomId, content, timestamp });
      } catch (error) {
          this.logger.error(`Failed to persist chat message: ${error.message}`);
      }

      // A failed notification shouldn't stop the message from being
      // acknowledged; the chat feature must not degrade because this
      // side-effect failed.
      try {
          const truncated = content.length > 100 ? content.slice(0, 100) + '…' : content;
          const notification = await this.notificationsService.createForUser(peerId, 'New message', truncated);
          this.liveKitGateway.notifyUser(peerId, notification);
      } catch (error) {
          this.logger.error(`Failed to create/push notification: ${error.message}`);
      }

      // Acknowledge message received (optional, can be used for client-side optimistic UI updates)
      client.emit('messageAcknowledged', { id: 'temp-id', ...message });
  }

  /**
   * The sender re-loaded per message (refused once deactivated, even with a
   * live socket) and a peer who is still an Active user of the sender's
   * Company. Otherwise nothing is saved, broadcast or notified.
   */
  private async senderOf (client: ChatSocket): Promise<{ caller: Caller; peerId: number; chatRoomId: string }> {
      const { callerId, peerId, chatRoomId } = client?.data ?? {};
      const caller = callerId === undefined ? null : await this.callerService.load(callerId);
      if (!caller || peerId === undefined || !chatRoomId) {
          throw new WsException('Unauthorized');
      }
      const peer = await this.loadPeer(peerId);
      if (!peer || peer.companyId !== caller.companyId || !isUserActive(peer)) {
          throw new WsException({ status: 403, message: 'Forbidden' });
      }
      return { caller, peerId, chatRoomId };
  }

  private loadPeer (peerId: number): Promise<PeerRow | null> {
      return this.usersRepository.findOneByCondition({
          where: { id: peerId },
          select: ['id', 'companyId', 'isActive', 'lastDayInCompany'],
      } as never) as Promise<PeerRow | null>;
  }
}
