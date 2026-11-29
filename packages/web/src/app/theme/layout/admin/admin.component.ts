import {
  Component,
  computed,
  inject,
  Signal,
  ChangeDetectionStrategy,
  effect,
} from '@angular/core';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { IncomingCallInvite, LiveKitWebSocketService } from '../../../pages/live-kit/live-kitWebSocket.service';
import { IncomingCallComponent } from '../../../components/incoming-call/incoming-call.componet';
import { ActiveCallData, LiveChatService } from '../../../tslen-components/live-chat/live-chat.service';
import { LoaderService } from '../../../services/loader.service';
import { ActiveMeetingCallService } from '../../../pages/live-kit/active-meeting-call.service';
import { AuthenticationService } from '../../../services/auth.service';
import { ShellStateService } from '../../../shell/shell-state.service';
import { visibleNavGroups } from '../../../shell/shell-navigation';
import { routeHasPageHeader } from '../../../shell/page-header/page-header-route';
import { NavigationEnd, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map, startWith } from 'rxjs/operators';

/** Dialog result when the invite stopped ringing elsewhere: nothing is sent back to the server. */
const ENDED_ELSEWHERE = 'ended-elsewhere';
/** Matches the server's Call invite expiry. */
const INCOMING_RING_TIMEOUT_MS = 60_000;

@Component({
  selector: 'app-admin',
  templateUrl: './admin.component.html',
  styleUrls: ['./admin.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
/**
 * The app shell (ADR 0002): full-width top bar over a sidenav that collapses
 * to an icon rail on wide screens and becomes a slide-over drawer below
 * 960px. Also hosts the app-wide call overlays.
 */
export class AdminComponent {
  protected readonly shell = inject(ShellStateService);
  private readonly caller = inject(AuthenticationService).authDataSignal;
  readonly navGroups = computed(() => visibleNavGroups(this.caller().role));
  private readonly router = inject(Router);
  /** Pages not yet on <app-page-header> still get the legacy breadcrumb/title. */
  readonly showLegacyBreadcrumb = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      startWith(null),
      map(() => !routeHasPageHeader(this.router.routerState.snapshot.root)),
    ),
    { initialValue: true },
  );

  private dialogRef?: MatDialogRef<IncomingCallComponent, boolean | typeof ENDED_ELSEWHERE>;
  private ringingInviteId?: string;
  private liveChatService: LiveChatService = inject(LiveChatService);
  public loaderService: LoaderService = inject(LoaderService);
  private activeMeetingCallService: ActiveMeetingCallService = inject(ActiveMeetingCallService);
  public activeCallData: Signal<ActiveCallData | null> =
    this.liveChatService.getActiveCallData();
  public activeMeetingCall = this.activeMeetingCallService.activeCall;
  public showCall = false;
  public callMinimized = true;

  constructor(
    private dialog: MatDialog,
    private liveKitWebSocketService: LiveKitWebSocketService,
  ) {
    // Listen for incoming calls
    this.liveKitWebSocketService.incomingCall$.subscribe((data) => {
      this.handleIncomingCall(data);
    });
    // The invite was answered in another tab, or rejected / cancelled.
    effect(() => {
      const inviteId = this.liveKitWebSocketService.endedInvite();
      if (inviteId && this.dialogRef && this.ringingInviteId === inviteId) {
        this.dialogRef.close(ENDED_ELSEWHERE);
      }
    });
  }

  handleIncomingCall(data: IncomingCallInvite) {
    if (!data?.inviteId) {
      // Left over from before invites had ids; the server can't act on it.
      localStorage.removeItem('incoming_call');
      return;
    }
    if (this.dialogRef && this.ringingInviteId === data.inviteId) {
      // Already ringing for this invite (e.g. replayed from localStorage on a presence update).
      return;
    }
    this.ringingInviteId = data.inviteId;
    localStorage.setItem('incoming_call', JSON.stringify(data));
    const audio = new Audio('assets/audio/call.mp3');
    audio.loop = true;
    audio.play().catch((error) => {
      console.error(error);
    });
    this.dialogRef = this.dialog.open(IncomingCallComponent, {
      disableClose: true,
      data: {
        callerId: data.callerId,
        callerName: data.callerName,
        callerLastName: data.callerLastName,
        img: data.img,
        audio,
      },
    });
    // Fallback if no ending event arrives: the server drops an unanswered
    // invite after 60s, so stop ringing then rather than forever.
    const ringTimeout = setTimeout(() => this.dialogRef?.close(ENDED_ELSEWHERE), INCOMING_RING_TIMEOUT_MS);
    this.dialogRef.afterClosed().subscribe((accepted: boolean | typeof ENDED_ELSEWHERE) => {
      clearTimeout(ringTimeout);
      this.dialogRef = undefined;
      this.ringingInviteId = undefined;
      audio.pause();
      audio.currentTime = 0;
      localStorage.removeItem('incoming_call');
      // Only the invite id goes back; the server knows who is calling whom
      // and answers both sides with the room to join (see call_accepted).
      if (accepted === ENDED_ELSEWHERE) {
        return;
      }
      if (accepted) {
        this.liveKitWebSocketService.acceptCall(data);
      } else {
        this.liveKitWebSocketService.rejectCall(data.inviteId);
      }
    });
  }

  onCloseCall() {
    this.liveChatService.setActiveCallData(null);
  }

  onCloseMeetingCall() {
    this.activeMeetingCallService.clear();
  }
}
