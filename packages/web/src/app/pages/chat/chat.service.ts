import { Injectable, OnDestroy } from '@angular/core';
import { io, Socket } from 'socket.io-client';
import { Observable, Subject } from 'rxjs';
import {ConfigurationService} from "../../services/ConfigurationService";
import {ChatMessage} from "@tslen-workhub/shared";

/** The server derives the room from the handshake, so a message carries only its text. */
interface OutgoingChatMessage {
  content: string;
}

@Injectable({
  providedIn: 'root',
})
export class ChatService implements OnDestroy {
  private socket: Socket;
  private messageSubject: Subject<ChatMessage> = new Subject<ChatMessage>();
  private chatHistorySubject: Subject<ChatMessage[]> = new Subject<ChatMessage[]>();
  private connectedSubject: Subject<boolean> = new Subject<boolean>();
  private errorSubject: Subject<string> = new Subject<string>();
  /** Reconnects after a server-initiated disconnect, backing off 1s, 2s, 4s, 8s, 16s. */
  private static readonly MAX_RECONNECTS = 5;
  private static readonly BASE_DELAY_MS = 1000;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
      private configService: ConfigurationService
  ) {
    // The connection is opened per Direct chat by listenForEvents(peerId).
  }

  protected createSocket(url: string, options: Parameters<typeof io>[1]): Socket {
    return io(url, options);
  }

  /**
   * Opens the Direct chat with `peerId`. Identity comes only from the JWT in
   * the handshake `auth`; the server builds the room from the caller and the
   * peer, so neither the local user id nor a room id is sent.
   */
  public listenForEvents(peerId: number): void {
    this.cancelReconnect();
    if (this.socket) {
      // Tear down the previous connection so it stops delivering events
      // before a new one is opened, otherwise both stay live and every
      // broadcast message gets delivered (and rendered) once per socket.
      this.socket.removeAllListeners();
      this.socket.disconnect();
    }

    const jwtToken = localStorage.getItem("jwtToken");
    const url = this.configService.getApiHost(false);
    const socketOptions = {
      // auth rides in the handshake payload itself, which (unlike
      // extraHeaders) survives the polling -> websocket upgrade.
      auth: {
        token: jwtToken,
        peerId,
      },
      transports: ['websocket', 'polling'],
      upgrade: true,
      rememberUpgrade: true,
    };
    this.socket = this.createSocket(url + '/chat', socketOptions);
    // `refused`: the server rejected this token / peer (auth_error);
    // retrying the same handshake is pointless. `keepError`: the disconnect
    // that follows a refusal or server failure shouldn't overwrite its
    // more useful message.
    let refused = false;
    let keepError = false;
    let reconnectAttempts = 0;

    this.socket.on('auth_error', () => {
      refused = true;
      keepError = true;
      this.errorSubject.next('Chat unavailable: you are not allowed to chat with this user.');
    });

    this.socket.on('connect_failed', () => {
      keepError = true;
      this.errorSubject.next('Chat server error. Please try again later.');
    });

    // The server answers a message it won't deliver with a socket
    // `exception` instead of a reply; its status says why.
    this.socket.on('exception', (error: { status?: unknown; message?: unknown } | string) => {
      this.errorSubject.next(ChatService.describeException(error));
    });

    this.socket.on('connect', () => {
      reconnectAttempts = 0;
      keepError = false;
      this.connectedSubject.next(true);
      this.errorSubject.next(''); // Clear any previous errors
    });

    this.socket.on('disconnect', (reason) => {
      this.connectedSubject.next(false);
      if (refused) {
        return;
      }
      if (!keepError) {
        this.errorSubject.next(`Disconnected: ${reason}`);
      }
      // The server drops a Direct chat when either user's access changes;
      // socket.io-client doesn't reconnect by itself after that, so do it
      // here and let the handshake re-check both users.
      if (reason === 'io server disconnect' && reconnectAttempts < ChatService.MAX_RECONNECTS) {
        const delay = ChatService.BASE_DELAY_MS * 2 ** reconnectAttempts;
        reconnectAttempts++;
        const socket = this.socket;
        this.reconnectTimer = setTimeout(() => {
          this.reconnectTimer = null;
          if (this.socket === socket) {
            socket.connect();
          }
        }, delay);
      }
    });

    this.socket.on('connect_error', (err) => {
      console.error('Connection error:', err.message);
      this.errorSubject.next(`Connection error: ${err.message}`);
    });

    this.socket.on('error', (errorMessage: string) => {
      console.error('Server error:', errorMessage);
      this.errorSubject.next(`Server error: ${errorMessage}`);
    });

    this.socket.on('message', (message: ChatMessage) => {
      this.messageSubject.next(message);
    });

    this.socket.on('chatHistory', (history: ChatMessage[]) => {
      this.chatHistorySubject.next(history);
    });

    // You can add more listeners for events like 'userJoined', 'userLeft', 'messageAcknowledged', etc.
  }

  // --- Public methods for components to interact with ---

  // Get observables for events
  getMessages(): Observable<ChatMessage> {
    return this.messageSubject.asObservable();
  }

  getChatHistory(): Observable<ChatMessage[]> {
    return this.chatHistorySubject.asObservable();
  }

  getConnectedStatus(): Observable<boolean> {
    return this.connectedSubject.asObservable();
  }

  getErrors(): Observable<string> {
    return this.errorSubject.asObservable();
  }

  // Send a message to the server
  sendMessage(content: string): void {
    if (this.socket?.connected) {
      const message: OutgoingChatMessage = { content };
      this.socket.emit('sendMessage', message);
    } else {
      console.warn('Socket not connected. Cannot send message.');
      this.errorSubject.next('Not connected to chat server. Please refresh or check connection.');
    }
  }

  // Manual connect (if needed, though auto-connect is default)
  connect(): void {
    if (this.socket && !this.socket.connected) {
      this.socket.connect();
    }
  }

  // Manual disconnect
  disconnect(): void {
    if (this.socket?.connected) {
      this.socket.disconnect();
    }
  }

  private static describeException(error: { status?: unknown; message?: unknown } | string): string {
    if (typeof error === 'object' && error?.status === 403) {
      return 'Message not delivered: this user can no longer receive messages.';
    }
    if (error === 'Unauthorized' || (typeof error === 'object' && error?.message === 'Unauthorized')) {
      return 'Message not sent: you are no longer allowed to send messages. Please sign in again.';
    }
    return 'Message could not be sent. Please try again.';
  }

  private cancelReconnect(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  // Important: Clean up WebSocket connection on service destruction
  ngOnDestroy(): void {
    this.cancelReconnect();
    if (this.socket) {
      this.socket.disconnect();
    }
    this.messageSubject.complete();
    this.chatHistorySubject.complete();
    this.connectedSubject.complete();
    this.errorSubject.complete();
  }
}
