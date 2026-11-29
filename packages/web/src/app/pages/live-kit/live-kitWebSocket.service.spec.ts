import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { io } from 'socket.io-client';
import { LiveKitWebSocketService } from './live-kitWebSocket.service';
import { ConfigurationService } from '../../services/ConfigurationService';
import { AuthenticationService } from '../../services/auth.service';
import { Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { LiveChatService } from '../../tslen-components/live-chat/live-chat.service';
import { LiveKitEvents } from './enum/live-kit.enum';

jest.mock('socket.io-client');

function createFakeSocket () {
  const handlers: Record<string, (data?: unknown) => void> = {};
  const emitWithAck = jasmine.createSpy('emitWithAck');
  return {
    handlers,
    connected: true,
    on: jasmine.createSpy('on').and.callFake((event: string, cb: (data?: unknown) => void) => {
      handlers[event] = cb;
    }),
    emit: jasmine.createSpy('emit'),
    connect: jasmine.createSpy('connect'),
    emitWithAck,
    timeout: jasmine.createSpy('timeout').and.returnValue({ emitWithAck }),
  };
}

describe('LiveKitWebSocketService', () => {
  let service: LiveKitWebSocketService;
  let fakeSocket: ReturnType<typeof createFakeSocket>;
  let ioMock: jest.Mock;
  let liveChatService: { setActiveCallData: jasmine.Spy };
  let dialog: { closeAll: jasmine.Spy };

  beforeEach(() => {
    fakeSocket = createFakeSocket();
    ioMock = io as unknown as jest.Mock;
    ioMock.mockReset();
    ioMock.mockReturnValue(fakeSocket);
    localStorage.setItem('jwtToken', 'jwt-abc');
    liveChatService = { setActiveCallData: jasmine.createSpy('setActiveCallData') };
    dialog = { closeAll: jasmine.createSpy('closeAll') };

    TestBed.configureTestingModule({
      providers: [
        LiveKitWebSocketService,
        { provide: ConfigurationService, useValue: { getApiHost: () => 'http://localhost' } },
        { provide: AuthenticationService, useValue: { authDataSignal: signal({ id: 7 }) } },
        { provide: Router, useValue: {} },
        { provide: MatDialog, useValue: dialog },
        { provide: LiveChatService, useValue: liveChatService },
      ],
    });
    service = TestBed.inject(LiveKitWebSocketService);
    TestBed.flushEffects(); // toObservable(authDataSignal) emits -> socket is created
  });

  afterEach(() => {
    localStorage.removeItem('jwtToken');
    jest.useRealTimers();
  });

  describe('handshake', () => {
    it('authenticates with the JWT in the handshake auth only, never a header or a user id', () => {
      expect(ioMock).toHaveBeenCalledTimes(1);
      const [url, options] = ioMock.mock.calls[0];
      expect(url).toBe('http://localhost/live-kit');
      expect(options.extraHeaders).toBeUndefined();
      expect(options.query).toBeUndefined();

      const cb = jasmine.createSpy('cb');
      options.auth(cb);
      expect(cb).toHaveBeenCalledWith({ token: 'jwt-abc' });
    });

    it('re-reads the token on every (re)connect', () => {
      const options = ioMock.mock.calls[0][1];
      localStorage.setItem('jwtToken', 'jwt-refreshed');

      const cb = jasmine.createSpy('cb');
      options.auth(cb);

      expect(cb).toHaveBeenCalledWith({ token: 'jwt-refreshed' });
    });

    it('does not send a user id (or anything) on connect: the server registers presence itself', () => {
      fakeSocket.handlers['connect']();

      expect(fakeSocket.emit).not.toHaveBeenCalled();
    });

    it('does not reconnect after the server rejects the token', () => {
      jest.useFakeTimers();
      fakeSocket.handlers['auth_error']({ reason: 'unauthorized' });
      fakeSocket.handlers['disconnect']('io server disconnect');

      jest.advanceTimersByTime(60000);

      expect(fakeSocket.connect).not.toHaveBeenCalled();
    });

    it('reconnects with a backoff after a server-side handshake failure', () => {
      jest.useFakeTimers();
      fakeSocket.handlers['connect_failed']({ reason: 'server_error' });
      fakeSocket.handlers['disconnect']('io server disconnect');

      jest.advanceTimersByTime(1000);

      expect(fakeSocket.connect).toHaveBeenCalledTimes(1);
    });
  });

  it('emits on notification$ when the socket receives a notification event', (done) => {
    const payload = { id: 1, title: 'New message', message: 'hi', isRead: 0 };

    service.notification$.subscribe((received) => {
      expect(received).toEqual(payload);
      done();
    });

    fakeSocket.handlers[LiveKitEvents.NOTIFICATION](payload);
  });

  describe('starting a call (caller)', () => {
    it('sends only the callee id and resolves the server-made invite id', async () => {
      fakeSocket.emitWithAck.and.resolveTo({ inviteId: 'inv-1' });

      const inviteId = await service.startCall(2);

      expect(fakeSocket.timeout).toHaveBeenCalledWith(LiveKitWebSocketService.START_CALL_TIMEOUT_MS);
      expect(fakeSocket.emitWithAck).toHaveBeenCalledWith(LiveKitEvents.INCOMING_CALL, { calleeId: 2 });
      expect(inviteId).toBe('inv-1');
    });

    it('resolves null when the server refuses through its ack (no invite id)', async () => {
      fakeSocket.emitWithAck.and.resolveTo({ inviteId: null });

      expect(await service.startCall(2)).toBeNull();
    });

    it('is not refused by an unrelated socket exception while the ack is pending', async () => {
      let ack!: (value: unknown) => void;
      fakeSocket.emitWithAck.and.returnValue(new Promise((resolve) => { ack = resolve; }));

      const pending = service.startCall(2);
      fakeSocket.handlers['exception']?.({ status: 403, message: 'Forbidden' });
      ack({ inviteId: 'inv-1' });

      expect(await pending).toBe('inv-1');
    });

    it('resolves null when the ack times out', async () => {
      fakeSocket.emitWithAck.and.rejectWith(new Error('operation has timed out'));

      expect(await service.startCall(2)).toBeNull();
    });

    it('joins the server-made room and closes only its ringing dialog once the callee accepts', async () => {
      fakeSocket.emitWithAck.and.resolveTo({ inviteId: 'inv-1' });
      await service.startCall(2);
      const outgoingDialogRef = jasmine.createSpyObj('MatDialogRef', ['close']);
      service.registerOutgoingCallDialog(outgoingDialogRef);

      fakeSocket.handlers[LiveKitEvents.CALL_ACCEPTED]({ inviteId: 'inv-1', roomName: 'call-uuid', callerId: 7, calleeId: 2 });

      expect(outgoingDialogRef.close).toHaveBeenCalledWith(true);
      expect(dialog.closeAll).not.toHaveBeenCalled();
      expect(liveChatService.setActiveCallData).toHaveBeenCalledWith({ roomName: 'call-uuid', callerId: 7, calleeId: 2 });
    });

    it('cancels a ringing call with only the invite id', async () => {
      fakeSocket.emitWithAck.and.resolveTo({ inviteId: 'inv-1' });
      await service.startCall(2);

      service.cancelOutgoingCall();

      expect(fakeSocket.emit).toHaveBeenCalledWith(LiveKitEvents.CALL_REJECTED, { inviteId: 'inv-1' });
    });

    it('closes only its own ringing dialog (no closeAll) and does not echo a reject once the callee declined', async () => {
      fakeSocket.emitWithAck.and.resolveTo({ inviteId: 'inv-1' });
      await service.startCall(2);
      const outgoingDialogRef = jasmine.createSpyObj('MatDialogRef', ['close']);
      service.registerOutgoingCallDialog(outgoingDialogRef);

      fakeSocket.handlers[LiveKitEvents.CALL_REJECTED]({ inviteId: 'inv-1', callerId: 7, calleeId: 2 });
      service.cancelOutgoingCall(); // the dialog closing afterwards

      expect(outgoingDialogRef.close).toHaveBeenCalledWith(false);
      expect(dialog.closeAll).not.toHaveBeenCalled();
      expect(fakeSocket.emit).not.toHaveBeenCalled();
    });

    it('leaves its ringing dialog open when a different invite ends', async () => {
      fakeSocket.emitWithAck.and.resolveTo({ inviteId: 'inv-1' });
      await service.startCall(2);
      const outgoingDialogRef = jasmine.createSpyObj('MatDialogRef', ['close']);
      service.registerOutgoingCallDialog(outgoingDialogRef);

      fakeSocket.handlers[LiveKitEvents.CALL_REJECTED]({ inviteId: 'inv-other', callerId: 7, calleeId: 5 });

      expect(outgoingDialogRef.close).not.toHaveBeenCalled();
      expect(dialog.closeAll).not.toHaveBeenCalled();
    });

    it('cancels the invite when it rang unanswered too long, so the callee stops ringing too', async () => {
      jest.useFakeTimers();
      fakeSocket.emitWithAck.and.resolveTo({ inviteId: 'inv-1' });
      await service.startCall(2);
      const outgoingDialogRef = jasmine.createSpyObj('MatDialogRef', ['close']);
      service.registerOutgoingCallDialog(outgoingDialogRef);

      jest.advanceTimersByTime(LiveKitWebSocketService.RING_TIMEOUT_MS);
      service.cancelOutgoingCall(); // the dialog closing afterwards

      expect(LiveKitWebSocketService.RING_TIMEOUT_MS).toBeLessThan(60000);
      expect(fakeSocket.emit).toHaveBeenCalledTimes(1);
      expect(fakeSocket.emit).toHaveBeenCalledWith(LiveKitEvents.CALL_REJECTED, { inviteId: 'inv-1' });
      expect(outgoingDialogRef.close).toHaveBeenCalledWith(false);
    });

    it('rings a restored call only for the time it has left', () => {
      jest.useFakeTimers();
      service.trackOutgoingCall({ inviteId: 'inv-1', calleeId: 2 }, 5000);
      expect(service.isTrackingOutgoingCall('inv-1')).toBeTrue();

      jest.advanceTimersByTime(5000);

      expect(service.isTrackingOutgoingCall('inv-1')).toBeFalse();
      expect(fakeSocket.emit).toHaveBeenCalledWith(LiveKitEvents.CALL_REJECTED, { inviteId: 'inv-1' });
    });

    it('joins only for its own invite: a tab ringing another invite to the same callee stays out', async () => {
      fakeSocket.emitWithAck.and.resolveTo({ inviteId: 'inv-1' });
      await service.startCall(2);

      fakeSocket.handlers[LiveKitEvents.CALL_ACCEPTED]({ inviteId: 'inv-other', roomName: 'call-other', callerId: 7, calleeId: 2 });

      expect(liveChatService.setActiveCallData).not.toHaveBeenCalled();
    });
  });

  describe('answering a call (callee)', () => {
    it('accepts with only the invite id and joins the room the server sends back', () => {
      service.acceptCall({ inviteId: 'inv-9', callerId: 3 });

      expect(fakeSocket.emit).toHaveBeenCalledWith(LiveKitEvents.CALL_ACCEPTED, { inviteId: 'inv-9' });
      expect(liveChatService.setActiveCallData).not.toHaveBeenCalled();

      fakeSocket.handlers[LiveKitEvents.CALL_ACCEPTED]({ inviteId: 'inv-9', roomName: 'call-uuid', callerId: 3, calleeId: 7 });

      expect(liveChatService.setActiveCallData).toHaveBeenCalledWith({ roomName: 'call-uuid', callerId: 3, calleeId: 7 });
    });

    it('a stale accept from the same caller never joins a later invite', () => {
      service.acceptCall({ inviteId: 'inv-old', callerId: 3 }); // refused by the server, never answered

      fakeSocket.handlers[LiveKitEvents.CALL_ACCEPTED]({ inviteId: 'inv-new', roomName: 'call-new', callerId: 3, calleeId: 7 });

      expect(liveChatService.setActiveCallData).not.toHaveBeenCalled();
    });

    it('rejects with only the invite id', () => {
      service.rejectCall('inv-9');

      expect(fakeSocket.emit).toHaveBeenCalledWith(LiveKitEvents.CALL_REJECTED, { inviteId: 'inv-9' });
    });

    it('does not reject an invite the caller already cancelled', () => {
      fakeSocket.handlers[LiveKitEvents.CALL_REJECTED]({ inviteId: 'inv-9', callerId: 3, calleeId: 7 });

      service.rejectCall('inv-9');

      expect(fakeSocket.emit).not.toHaveBeenCalled();
    });
  });

  it('ignores CALL_ACCEPTED in a tab that neither started nor accepted that call, but marks the invite ended', () => {
    fakeSocket.handlers[LiveKitEvents.CALL_ACCEPTED]({ inviteId: 'inv-9', roomName: 'call-uuid', callerId: 3, calleeId: 7 });

    expect(liveChatService.setActiveCallData).not.toHaveBeenCalled();
    expect(service.endedInvite()).toBe('inv-9');
  });

  it('marks a rejected or cancelled invite as ended', () => {
    fakeSocket.handlers[LiveKitEvents.CALL_REJECTED]({ inviteId: 'inv-4', callerId: 3, calleeId: 7 });

    expect(service.endedInvite()).toBe('inv-4');
  });

  it('ignores a CALL_ACCEPTED without a room name', () => {
    service.acceptCall({ inviteId: 'inv-9', callerId: 3 });

    fakeSocket.handlers[LiveKitEvents.CALL_ACCEPTED]({ callerId: 3, calleeId: 7 });

    expect(liveChatService.setActiveCallData).not.toHaveBeenCalled();
  });
});
