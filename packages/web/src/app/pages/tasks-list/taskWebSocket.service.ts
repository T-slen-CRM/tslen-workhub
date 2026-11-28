import { Injectable } from '@angular/core';
import {io } from "socket.io-client";
import {Observable} from "rxjs";
import {ConfigurationService} from "../../services/ConfigurationService";

@Injectable({
  providedIn: 'root',
})
export class TaskWebSocketService {
  private socket: any;
  constructor(private configService: ConfigurationService) {
    const jwtToken = localStorage.getItem("jwtToken");
    const url = this.configService.getApiHost(false);
    const socketOptions = {
      // extraHeaders can't reach the server reliably: browsers' native
      // WebSocket API has no way to set custom headers, so a token sent that
      // way can silently disappear once the transport upgrades from polling.
      // auth rides in the handshake payload itself and works over both.
      auth: {
        token: jwtToken,
      },
    };
    this.socket = io(url + '/tasks', socketOptions);
    this.watchConnection();
  }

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

  /**
   * socket.io-client never reconnects on its own after the *server* closes
   * the connection ('io server disconnect'), which is what the tasks gateway
   * does on any failed handshake, including a transient DB error. Reconnect
   * here, reading the token afresh each time, with a bounded backoff.
   * Listeners registered via on() live on the socket object and survive
   * socket.connect(), so existing subscriptions keep working.
   */
  private watchConnection() {
    this.socket.on('auth_error', () => {
      this.rejectedToken = localStorage.getItem('jwtToken');
    });
    // Infrastructure failure on the server: the token itself was fine, so retry.
    this.socket.on('connect_failed', () => {
      this.rejectedToken = null;
    });
    this.socket.on('connect', () => {
      this.clearTimer(this.stableTimer);
      this.stableTimer = setTimeout(() => {
        this.reconnectAttempts = 0;
      }, TaskWebSocketService.STABLE_AFTER_MS);
    });
    this.socket.on('disconnect', (reason: string) => {
      this.clearTimer(this.stableTimer);
      if (reason === 'io server disconnect') {
        this.scheduleReconnect();
      }
    });
  }

  private clearTimer(timer: ReturnType<typeof setTimeout> | null) {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }

  private scheduleReconnect() {
    const token = localStorage.getItem('jwtToken');
    // No token: the user is logged out. Same rejected token: the server said no.
    if (!token || token === this.rejectedToken) {
      return;
    }
    if (this.reconnectAttempts >= TaskWebSocketService.MAX_RECONNECTS) {
      return;
    }
    this.clearTimer(this.reconnectTimer);
    const delay = TaskWebSocketService.BASE_DELAY_MS * 2 ** this.reconnectAttempts;
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      const fresh = localStorage.getItem('jwtToken');
      if (!fresh) {
        return;
      }
      this.socket.auth = { token: fresh };
      this.socket.connect();
    }, delay);
  }


  sendMessage(event: string, message: any){
    this.socket.emit(event, message);
  }

  getMessages(event: string) {
    const observable = new Observable<any>(observer => {
      const handler = (data: any) => observer.next(data);
      this.socket.on(event, handler);
      // Remove only this listener on unsubscribe. The socket is a shared,
      // providedIn: 'root' singleton with multiple independent subscribers
      // (task list live updates, task-detail live comments, ...) — disconnecting
      // it here would tear down every other subscriber's connection too, the
      // moment any single one of them unsubscribes (e.g. a task card closing).
      return () => { this.socket.off(event, handler); };
    });
    return observable;
  }
}
