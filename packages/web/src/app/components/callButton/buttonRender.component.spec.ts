import { TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import { TranslateModule } from '@ngx-translate/core';
import { ToastrService } from 'ngx-toastr';
import { CallButtonRendererComponent } from './buttonRender.component';
import { DataService } from 'src/app/services/data.service';
import { AuthenticationService } from 'src/app/services/auth.service';
import { LiveKitWebSocketService } from 'src/app/pages/live-kit/live-kitWebSocket.service';

describe('CallButtonRendererComponent', () => {
  let component: CallButtonRendererComponent;
  let liveKitWebSocketService: jasmine.SpyObj<LiveKitWebSocketService>;
  let afterClosed$: Subject<boolean | undefined>;
  let dialogRefSpy: any;
  let dialogOpenSpy: jasmine.Spy;
  let toastrSpy: jasmine.SpyObj<ToastrService>;

  beforeEach(() => {
    afterClosed$ = new Subject<boolean | undefined>();
    dialogRefSpy = { afterClosed: () => afterClosed$ };
    dialogOpenSpy = jasmine.createSpy('open').and.returnValue(dialogRefSpy);
    liveKitWebSocketService = jasmine.createSpyObj('LiveKitWebSocketService', [
      'startCall', 'cancelOutgoingCall', 'trackOutgoingCall', 'isTrackingOutgoingCall', 'registerOutgoingCallDialog', 'send',
    ]);
    liveKitWebSocketService.startCall.and.resolveTo('inv-1');
    toastrSpy = jasmine.createSpyObj('ToastrService', ['warning']);

    TestBed.configureTestingModule({
      imports: [CallButtonRendererComponent, TranslateModule.forRoot()],
      providers: [
        { provide: MatDialog, useValue: { open: dialogOpenSpy } },
        { provide: DataService, useValue: { getOneUser: () => of({ body: {} }) } },
        { provide: AuthenticationService, useValue: { authDataSignal: () => ({ id: 1, firstName: 'A', lastName: 'B', avatar: '' }) } },
        { provide: LiveKitWebSocketService, useValue: liveKitWebSocketService },
        { provide: ToastrService, useValue: toastrSpy },
      ],
    });

    const fixture = TestBed.createComponent(CallButtonRendererComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('selectedUserId', 2);
  });

  afterEach(() => {
    sessionStorage.removeItem('outgoing_call');
    localStorage.removeItem('outgoing_call');
  });

  it('starts the call with only the callee id; the server fills in the caller', async () => {
    await component.call();

    expect(liveKitWebSocketService.startCall).toHaveBeenCalledWith(2);
    expect(liveKitWebSocketService.send).not.toHaveBeenCalled();
  });

  it('remembers the invite id with the ringing call so a reload can still cancel it', async () => {
    await component.call();

    // Per tab (sessionStorage): another open tab never resumes or joins it.
    expect(JSON.parse(sessionStorage.getItem('outgoing_call')!)).toEqual({
      callerId: 1, calleeId: 2, inviteId: 'inv-1', startedAt: jasmine.any(Number),
    });
    expect(localStorage.getItem('outgoing_call')).toBeNull();
  });

  it('registers the outgoing-call dialog with LiveKitWebSocketService so CALL_ACCEPTED can close just this one', async () => {
    await component.call();

    expect(liveKitWebSocketService.registerOutgoingCallDialog).toHaveBeenCalledWith(dialogRefSpy);
  });

  it('does not ring and tells the user when the server refuses the call', async () => {
    liveKitWebSocketService.startCall.and.resolveTo(null);

    await component.call();

    expect(dialogOpenSpy).not.toHaveBeenCalled();
    expect(toastrSpy.warning).toHaveBeenCalled();
    expect(sessionStorage.getItem('outgoing_call')).toBeNull();
  });

  it('does not cancel when the dialog closes because the call was accepted', async () => {
    await component.call();

    afterClosed$.next(true);

    expect(liveKitWebSocketService.cancelOutgoingCall).not.toHaveBeenCalled();
  });

  it('cancels the invite when the dialog closes without acceptance', async () => {
    await component.call();

    afterClosed$.next(undefined);

    expect(liveKitWebSocketService.cancelOutgoingCall).toHaveBeenCalled();
    expect(sessionStorage.getItem('outgoing_call')).toBeNull();
  });

  it('resumes a still-ringing call restored after a reload, ringing only for the time it has left', () => {
    sessionStorage.setItem('outgoing_call', JSON.stringify({ callerId: 1, calleeId: 2, inviteId: 'inv-1', startedAt: Date.now() - 50_000 }));

    component.ngOnInit();

    const [call, ringLeftMs] = liveKitWebSocketService.trackOutgoingCall.calls.mostRecent().args;
    expect(call).toEqual({ inviteId: 'inv-1', calleeId: 2 });
    expect(ringLeftMs).toBeGreaterThan(0);
    expect(ringLeftMs).toBeLessThanOrEqual(LiveKitWebSocketService.RING_TIMEOUT_MS - 50_000);
    expect(dialogOpenSpy).toHaveBeenCalled();
  });

  it('does not restore a second time when another call button already did (one per grid row)', () => {
    sessionStorage.setItem('outgoing_call', JSON.stringify({ callerId: 1, calleeId: 2, inviteId: 'inv-1', startedAt: Date.now() }));
    liveKitWebSocketService.isTrackingOutgoingCall.and.returnValue(true);

    component.ngOnInit();

    expect(liveKitWebSocketService.trackOutgoingCall).not.toHaveBeenCalled();
    expect(dialogOpenSpy).not.toHaveBeenCalled();
  });

  it('drops a stored call whose ringing time has run out', () => {
    sessionStorage.setItem('outgoing_call', JSON.stringify({
      callerId: 1, calleeId: 2, inviteId: 'inv-1', startedAt: Date.now() - LiveKitWebSocketService.RING_TIMEOUT_MS - 1,
    }));

    component.ngOnInit();

    expect(liveKitWebSocketService.trackOutgoingCall).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('outgoing_call')).toBeNull();
  });

  it('drops a stored call without an invite id instead of restoring it', () => {
    sessionStorage.setItem('outgoing_call', JSON.stringify({ callerId: 1, calleeId: 2 }));

    component.ngOnInit();

    expect(dialogOpenSpy).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('outgoing_call')).toBeNull();
  });
});
