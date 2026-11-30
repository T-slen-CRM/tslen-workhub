import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Subject } from 'rxjs';
import { signal, WritableSignal } from '@angular/core';
import { AdminComponent } from './admin.component';
import { IncomingCallInvite, LiveKitWebSocketService } from '../../../pages/live-kit/live-kitWebSocket.service';
import { LiveChatService } from '../../../tslen-components/live-chat/live-chat.service';
import { AuthenticationService } from '../../../services/auth.service';
import { NavBadgesService } from '../../../shell/nav-badges.service';

describe('AdminComponent incoming calls', () => {
  let component: AdminComponent;
  let liveKit: jasmine.SpyObj<LiveKitWebSocketService>;
  let liveChatService: jasmine.SpyObj<LiveChatService>;
  let afterClosed$: Subject<boolean | string | undefined>;
  let dialogOpenSpy: jasmine.Spy;
  let endedInvite: WritableSignal<string | null>;
  const invite: IncomingCallInvite = {
    inviteId: 'inv-1', callerId: 3, callerName: 'Ada', callerLastName: 'Lovelace', calleeId: 7, img: null,
  };

  beforeEach(() => {
    afterClosed$ = new Subject<boolean | string | undefined>();
    dialogOpenSpy = jasmine.createSpy('open').and.callFake(() => ({
      afterClosed: () => afterClosed$,
      close: (result?: boolean | string) => afterClosed$.next(result),
    }));
    liveKit = jasmine.createSpyObj('LiveKitWebSocketService', ['acceptCall', 'rejectCall', 'send']);
    (liveKit as unknown as { incomingCall$: Subject<IncomingCallInvite> }).incomingCall$ = new Subject();
    endedInvite = signal<string | null>(null);
    (liveKit as unknown as { endedInvite: WritableSignal<string | null> }).endedInvite = endedInvite;
    liveChatService = jasmine.createSpyObj('LiveChatService', ['getActiveCallData', 'setActiveCallData']);

    TestBed.configureTestingModule({
      providers: [
        { provide: LiveChatService, useValue: liveChatService },
        // The shell's own dependencies (#22); not under test here.
        { provide: AuthenticationService, useValue: { authDataSignal: signal({ id: 7, role: 'user' }) } },
        { provide: NavBadgesService, useValue: { load: () => undefined, badges: signal({}) } },
      ],
    });
    // AdminComponent is a non-standalone shell with a heavy template; only its
    // call-handling logic is under test, so build the class directly.
    component = TestBed.runInInjectionContext(() => new AdminComponent(
      { open: dialogOpenSpy } as unknown as MatDialog,
      liveKit as unknown as LiveKitWebSocketService,
    ));
  });

  afterEach(() => {
    localStorage.removeItem('incoming_call');
    jest.useRealTimers();
  });

  it('stops ringing without answering once the invite has expired on the server', () => {
    jest.useFakeTimers();
    component.handleIncomingCall(invite);

    jest.advanceTimersByTime(60_000);

    expect(liveKit.acceptCall).not.toHaveBeenCalled();
    expect(liveKit.rejectCall).not.toHaveBeenCalled();
    expect(localStorage.getItem('incoming_call')).toBeNull();
  });

  it('accepts with the invite and waits for the server room instead of starting the call itself', () => {
    component.handleIncomingCall(invite);

    afterClosed$.next(true);

    expect(liveKit.acceptCall).toHaveBeenCalledWith(invite);
    expect(liveKit.send).not.toHaveBeenCalled();
    expect(liveChatService.setActiveCallData).not.toHaveBeenCalled();
  });

  it('rejects with only the invite id', () => {
    component.handleIncomingCall(invite);

    afterClosed$.next(false);

    expect(liveKit.rejectCall).toHaveBeenCalledWith('inv-1');
  });

  it('keeps the invite id in the call stored for a reload', () => {
    component.handleIncomingCall(invite);

    expect(JSON.parse(localStorage.getItem('incoming_call')!).inviteId).toBe('inv-1');
  });

  it('does not open a second ringing dialog for the same invite', () => {
    component.handleIncomingCall(invite);
    component.handleIncomingCall(invite);

    expect(dialogOpenSpy).toHaveBeenCalledTimes(1);
  });

  it('drops a stored call without an invite id', () => {
    localStorage.setItem('incoming_call', '{"callerId":3}');

    component.handleIncomingCall({ callerId: 3 } as IncomingCallInvite);

    expect(dialogOpenSpy).not.toHaveBeenCalled();
    expect(localStorage.getItem('incoming_call')).toBeNull();
  });

  it('stops ringing without answering when the invite ended elsewhere (other tab accepted, caller cancelled)', () => {
    component.handleIncomingCall(invite);

    endedInvite.set('inv-1');
    TestBed.tick();

    expect(liveKit.acceptCall).not.toHaveBeenCalled();
    expect(liveKit.rejectCall).not.toHaveBeenCalled();
    expect(localStorage.getItem('incoming_call')).toBeNull();
    component.handleIncomingCall(invite);
    expect(dialogOpenSpy).toHaveBeenCalledTimes(2);
  });

  it('keeps ringing when a different invite ends', () => {
    component.handleIncomingCall(invite);

    endedInvite.set('inv-other');
    TestBed.tick();
    afterClosed$.next(false);

    expect(liveKit.rejectCall).toHaveBeenCalledWith('inv-1');
  });
});
