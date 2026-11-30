import {
  Component,
  inject,
  OnInit,
  Signal,
  ChangeDetectionStrategy,
  effect,
} from '@angular/core';
import { NextConfig } from '../../../app-config';
import { Location } from '@angular/common';
import {
  animate,
  animateChild,
  group,
  query,
  style,
  transition,
  trigger,
} from '@angular/animations';
import { ChildrenOutletContexts, Router } from '@angular/router';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { IncomingCallInvite, LiveKitWebSocketService } from '../../../pages/live-kit/live-kitWebSocket.service';
import { IncomingCallComponent } from '../../../components/incoming-call/incoming-call.componet';
import { ActiveCallData, LiveChatService } from '../../../tslen-components/live-chat/live-chat.service';
import { LoaderService } from '../../../services/loader.service';
import { ActiveMeetingCallService } from '../../../pages/live-kit/active-meeting-call.service';

/** Dialog result when the invite stopped ringing elsewhere: nothing is sent back to the server. */
const ENDED_ELSEWHERE = 'ended-elsewhere';
/** Matches the server's Call invite expiry. */
const INCOMING_RING_TIMEOUT_MS = 60_000;

@Component({
  selector: 'app-admin',
  templateUrl: './admin.component.html',
  styleUrls: ['./admin.component.scss'],
  animations: [
    trigger('routeAnimations', [
      transition('* => *', [
        style({ position: 'relative' }),
        query(
          ':enter, :leave',
          [
            style({
              position: 'absolute',
              top: 60,
              left: 0,
              width: '100%',
            }),
          ],
          { optional: true },
        ),
        query(':enter', [style({ left: '100%' })], { optional: true }),
        query(':leave', animateChild(), { optional: true }),
        group([
          query(':leave', [animate('0.3s', style({ left: '-100%' }))], {
            optional: true,
          }),
          query(':enter', [animate('0.3s', style({ left: '0%' }))], {
            optional: true,
          }),
        ]),
        query(':enter', animateChild(), { optional: true }),
      ]),
    ]),
  ],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class AdminComponent implements OnInit {
  public nextConfig: any;
  public navCollapsed: boolean;
  public navCollapsedMob: boolean;
  public windowWidth: number;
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
    private location: Location,
    private contexts: ChildrenOutletContexts,
    private router: Router,
    private dialog: MatDialog,
    private liveKitWebSocketService: LiveKitWebSocketService,
  ) {
    this.nextConfig = NextConfig.config;
    let currentURL = this.location.path();
    const baseHerf = this.location['_baseHref'];
    if (baseHerf) {
      currentURL = baseHerf + this.location.path();
    }

    this.windowWidth = window.innerWidth;

    if (
      currentURL === baseHerf + '/layout/collapse-menu' ||
      currentURL === baseHerf + '/layout/box' ||
      (this.windowWidth >= 992 && this.windowWidth <= 1024)
    ) {
      this.nextConfig.collapseMenu = true;
    }

    this.navCollapsed =
      this.windowWidth >= 992 ? this.nextConfig.collapseMenu : false;
    this.navCollapsedMob = false;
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

  ngOnInit() {
    if (this.windowWidth < 992) {
      this.nextConfig.layout = 'vertical';
      setTimeout(() => {
        document
          .querySelector('.pcoded-navbar')
          .classList.add('menupos-static');
        (
          document.querySelector('#nav-ps-next') as HTMLElement
        ).style.maxHeight = '100%'; // 100% amit
      }, 500);
    }
  }

  navMobClick() {
    if (this.windowWidth < 992) {
      if (
        this.navCollapsedMob &&
        !document
          .querySelector('app-navigation.pcoded-navbar')
          .classList.contains('mob-open')
      ) {
        this.navCollapsedMob = !this.navCollapsedMob;
        setTimeout(() => {
          this.navCollapsedMob = !this.navCollapsedMob;
        }, 100);
      } else {
        this.navCollapsedMob = !this.navCollapsedMob;
      }
    }
  }

  getState(_outlet) {
    return this.contexts.getContext('primary')?.route?.snapshot?.data?.[
      'animation'
    ];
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
