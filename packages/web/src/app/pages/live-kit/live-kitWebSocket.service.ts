import {inject, Injectable, signal, WritableSignal} from '@angular/core';
import { io, Socket } from 'socket.io-client';
import { ConfigurationService } from '../../services/ConfigurationService';
import { AuthenticationService } from 'src/app/services/auth.service';
import { LiveKitEvents } from './enum/live-kit.enum';
import { MatDialogRef } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { toObservable } from '@angular/core/rxjs-interop';
import { Subject, filter, take } from 'rxjs';
import {LiveChatService} from "../../tslen-components/live-chat/live-chat.service";

/** What the server sends the callee on `incoming_call`; the server fills in the caller's profile. */
export interface IncomingCallInvite {
  inviteId: string;
  callerId: number;
  callerName: string;
  callerLastName: string;
  calleeId: number;
  img: string | null;
}

/** What the server sends both participants on `call_accepted`. */
export interface AcceptedCall {
  inviteId: string;
  roomName: string;
  callerId: number;
  calleeId: number;
}

/** A Call this tab started (caller side) and that is still ringing. */
export interface OutgoingCall {
  inviteId: string;
  calleeId: number;
}

@Injectable({
  providedIn: 'root',
})
export class LiveKitWebSocketService {
  private socket: Socket;

  private onlineStatusSignalInternal: WritableSignal<Record<string, boolean>> = signal({});
  public readonly onlineStatusSignal = this.onlineStatusSignalInternal;
  public readonly onlineStatus$ = toObservable(this.onlineStatusSignalInternal);

  private incomingCall = new Subject<IncomingCallInvite>();
  public readonly incomingCall$ = this.incomingCall.asObservable();
  private endedInviteInternal = signal<string | null>(null);
  /** The last invite that stopped ringing elsewhere: accepted in another tab, rejected, cancelled or expired. */
  public readonly endedInvite = this.endedInviteInternal.asReadonly();
  private notification = new Subject<any>();
  public readonly notification$ = this.notification.asObservable();
  private liveChatService = inject(LiveChatService);
  /** Tracks the caller's own "calling..." dialog so CALL_ACCEPTED can close
   * just that one instead of every dialog open in the app. */
  private outgoingCallDialogRef?: MatDialogRef<any, boolean>;
  /** The invite this tab started and is still ringing (caller side). */
  private outgoingCall: OutgoingCall | null = null;
  /** The invite this tab accepted and is waiting on `call_accepted` for (callee side). */
  private acceptedInvite: { inviteId: string; callerId: number } | null = null;
  /** Invites the other participant already ended, so closing their dialog doesn't echo a reject. */
  private endedInviteIds = new Set<string>();
  private ringTimer: ReturnType<typeof setTimeout> | null = null;

  /** How long startCall() waits for the server's ack before giving up. */
  static readonly START_CALL_TIMEOUT_MS = 5000;
  /**
   * The server drops an unanswered invite after 60s. The caller gives up a
   * little earlier, while its cancel can still reach the server and stop the
   * callee's ringing too.
   */
  static readonly RING_TIMEOUT_MS = 55000;
  /** Max reconnect attempts after a server-initiated disconnect, backing off 1s, 2s, 4s, 8s, 16s. */
  private static readonly MAX_RECONNECTS = 5;
  private static readonly BASE_DELAY_MS = 1000;
  /** A connection that lasts this long counts as healthy and refills the attempt budget. */
  private static readonly STABLE_AFTER_MS = 10000;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private stableTimer: ReturnType<typeof setTimeout> | null = null;
  /** Token the server rejected (`auth_error`); retrying with it again is pointless. */
  private rejectedToken: string | null = null;

  registerOutgoingCallDialog(ref: MatDialogRef<any, boolean>): void {
    this.outgoingCallDialogRef = ref;
  }

  constructor(
    private configService: ConfigurationService,
    private authService: AuthenticationService,
    private router: Router,
  ) {
    this.connect();
  }

  private connect(): void {
    const url = this.configService.getApiHost(false);

    const socketOptions = {
      // The server identifies the user from this token only. The function
      // form re-reads it on every (re)connect, so a refreshed token is used.
      auth: (cb: (data: { token: string | null }) => void) => {
        cb({ token: localStorage.getItem('jwtToken') });
      },
      transports: ['websocket', 'polling'],
      upgrade: true,
      rememberUpgrade: true,
    };

    // Wait for a logged-in user before connecting. The server joins the
    // socket to its user and Company rooms and sends presence itself, so
    // there is nothing to register.
    toObservable(this.authService.authDataSignal).pipe(
      filter(auth => !!auth?.id),
      take(1)
    ).subscribe(() => {
      this.socket = io(`${url}/live-kit`, socketOptions);
      this.watchConnection();
      this.registerSocketListeners();
    });
  }

  /**
   * The server refuses a bad handshake with `auth_error` (bad token) or
   * `connect_failed` (its own failure) and then disconnects, after which
   * socket.io-client never reconnects on its own. Retry with a bounded
   * backoff, except with a token the server already rejected.
   */
  private watchConnection(): void {
    this.socket.on('auth_error', () => {
      this.rejectedToken = localStorage.getItem('jwtToken');
    });
    this.socket.on('connect_failed', () => {
      this.rejectedToken = null;
    });
    this.socket.on('connect', () => {
      this.clearTimer(this.stableTimer);
      this.stableTimer = setTimeout(() => {
        this.reconnectAttempts = 0;
      }, LiveKitWebSocketService.STABLE_AFTER_MS);
    });
    this.socket.on('disconnect', (reason: string) => {
      this.clearTimer(this.stableTimer);
      if (reason === 'io server disconnect') {
        this.scheduleReconnect();
      }
    });
  }

  private clearTimer(timer: ReturnType<typeof setTimeout> | null): void {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }

  private scheduleReconnect(): void {
    const token = localStorage.getItem('jwtToken');
    if (!token || token === this.rejectedToken) {
      return;
    }
    if (this.reconnectAttempts >= LiveKitWebSocketService.MAX_RECONNECTS) {
      return;
    }
    this.clearTimer(this.reconnectTimer);
    const delay = LiveKitWebSocketService.BASE_DELAY_MS * 2 ** this.reconnectAttempts;
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (localStorage.getItem('jwtToken')) {
        this.socket.connect();
      }
    }, delay);
  }

  private registerSocketListeners(): void {
    this.socket.on(LiveKitEvents.ONLINE_USERS, (data) => {
      let online;
      try {
        online = JSON.parse(data);
      } catch (e) {
        console.error('❌ JSON parse error:', e);
        return;
      }

      const statusMap: Record<string, boolean> = {};
      for (const id of online.users) {
        statusMap[id] = true;
      }

      this.onlineStatusSignalInternal.set(statusMap);

      const savedCall = localStorage.getItem('incoming_call');
      if (savedCall) {
        try {
          const callData = JSON.parse(savedCall);
          this.incomingCall.next(callData);
        } catch (e) {
          console.error('❌ Error parsing incoming_call from localStorage:', e);
        }
      }
    });

    this.socket.on(LiveKitEvents.INCOMING_CALL, (data: IncomingCallInvite) => {
      this.incomingCall.next(data);
    });

    // Sent to every tab of both participants; only the tab that started or
    // accepted this very invite joins the server-made room.
    this.socket.on(LiveKitEvents.CALL_ACCEPTED, (data: AcceptedCall) => {
      const { inviteId, roomName, callerId, calleeId } = data ?? ({} as AcceptedCall);
      if (!inviteId || !roomName || !callerId || !calleeId) {
        console.error('⚠️ Invalid CALL_ACCEPTED data', data);
        return;
      }
      const startedHere = this.outgoingCall?.inviteId === inviteId;
      const acceptedHere = this.acceptedInvite?.inviteId === inviteId;
      if (!startedHere && !acceptedHere) {
        // Accepted in another of this user's tabs: stop ringing here.
        this.endedInviteInternal.set(inviteId);
        return;
      }
      if (startedHere) {
        this.clearOutgoingCall();
        this.outgoingCallDialogRef?.close(true);
        this.outgoingCallDialogRef = undefined;
      }
      if (acceptedHere) {
        this.acceptedInvite = null;
      }
      this.liveChatService.setActiveCallData({ roomName, callerId: +callerId, calleeId: +calleeId });
    });

    // Sent to every tab of both participants when either one ends a ringing
    // invite. Only this invite's own dialogs close: the caller's "calling..."
    // dialog here, the callee's ringing dialog via `endedInvite`.
    this.socket.on(LiveKitEvents.CALL_REJECTED, (data: { inviteId?: string }) => {
      const inviteId = data?.inviteId;
      if (!inviteId) {
        return;
      }
      this.endedInviteIds.add(inviteId);
      this.endedInviteInternal.set(inviteId);
      if (this.outgoingCall?.inviteId === inviteId) {
        this.clearOutgoingCall();
        this.outgoingCallDialogRef?.close(false);
        this.outgoingCallDialogRef = undefined;
      }
    });

    this.socket.on(LiveKitEvents.NOTIFICATION, (data: any) => {
      this.notification.next(data);
    });
  }

  /**
   * Starts a Call to `calleeId`. Resolves the server's invite id, or null
   * when the server refuses it (its ack carries no invite) or doesn't
   * answer in time.
   */
  async startCall(calleeId: number): Promise<string | null> {
    if (!this.socket?.connected) {
      console.warn('⚠️ Socket not connected. Cannot start a call.');
      return null;
    }
    try {
      const ack = await (this.socket
        .timeout(LiveKitWebSocketService.START_CALL_TIMEOUT_MS)
        .emitWithAck(LiveKitEvents.INCOMING_CALL, { calleeId }) as Promise<{ inviteId?: string | null } | undefined>);
      const inviteId = ack?.inviteId;
      if (!inviteId) {
        return null;
      }
      this.trackOutgoingCall({ inviteId, calleeId });
      return inviteId;
    } catch {
      return null; // ack timed out
    }
  }

  /**
   * Tracks a ringing outgoing Call (also one restored after a reload, with
   * only the ringing time it has left). When it runs out, the Call is
   * cancelled, which also stops the callee's ringing.
   */
  trackOutgoingCall(call: OutgoingCall, ringForMs = LiveKitWebSocketService.RING_TIMEOUT_MS): void {
    this.clearOutgoingCall();
    this.outgoingCall = call;
    this.ringTimer = setTimeout(() => {
      this.cancelOutgoingCall();
      this.outgoingCallDialogRef?.close(false);
      this.outgoingCallDialogRef = undefined;
    }, ringForMs);
  }

  /** Whether this tab is already tracking that ringing invite (so a restore doesn't open a second dialog). */
  isTrackingOutgoingCall(inviteId: string): boolean {
    return this.outgoingCall?.inviteId === inviteId;
  }

  /** Caller hangs up while it's still ringing. No-op once the call was answered or ended. */
  cancelOutgoingCall(): void {
    const call = this.outgoingCall;
    this.clearOutgoingCall();
    if (call) {
      this.send(LiveKitEvents.CALL_REJECTED, { inviteId: call.inviteId });
    }
  }

  /** Callee accepts; the room arrives with the server's `call_accepted`. */
  acceptCall(invite: Pick<IncomingCallInvite, 'inviteId' | 'callerId'>): void {
    this.acceptedInvite = { inviteId: invite.inviteId, callerId: +invite.callerId };
    this.send(LiveKitEvents.CALL_ACCEPTED, { inviteId: invite.inviteId });
  }

  /** Callee declines. Skipped when the caller already cancelled this invite. */
  rejectCall(inviteId: string): void {
    if (this.endedInviteIds.delete(inviteId)) {
      return;
    }
    this.send(LiveKitEvents.CALL_REJECTED, { inviteId });
  }

  private clearOutgoingCall(): void {
    this.clearTimer(this.ringTimer);
    this.ringTimer = null;
    this.outgoingCall = null;
  }

  send(event: string, data?: unknown): void {
    if (this.socket?.connected) {
      this.socket.emit(event, data);
    } else {
      console.warn('⚠️ Socket not connected. Cannot send event:', event);
    }
  }
}
