import {
  Component,
  inject,
  input,
  OnInit,
  ChangeDetectionStrategy,
} from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { ModalLiveKit } from '../model-live-kit/model-live-kit.component';
import { DataService } from 'src/app/services/data.service';
import { AuthenticationService } from 'src/app/services/auth.service';
import { TranslateModule } from '@ngx-translate/core';
import { LiveKitWebSocketService } from 'src/app/pages/live-kit/live-kitWebSocket.service';
import { ToastrService } from 'ngx-toastr';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

/** This tab's still-ringing outgoing Call, kept across a reload of the same tab only. */
const OUTGOING_CALL_KEY = 'outgoing_call';

@Component({
  selector: 'app-call-button-renderer',
  imports: [TranslateModule, MatButtonModule, MatIconModule],
  templateUrl: './buttonRender.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./buttonRender.component.scss'],
})
export class CallButtonRendererComponent implements OnInit {
  params: any;
  block: boolean;
  public user = this.auth.authDataSignal();
  public selectedUserId = input<number>();
  private toastr = inject(ToastrService);

  constructor(
    private dialog: MatDialog,
    private dataService: DataService,
    private auth: AuthenticationService,
    public liveKitWebSocketService: LiveKitWebSocketService,
  ) {}

  ngOnInit() {
    // Left over from before the ringing call was kept per tab.
    localStorage.removeItem(OUTGOING_CALL_KEY);
    const activeCall = sessionStorage.getItem(OUTGOING_CALL_KEY);
    if (!activeCall) {
      return;
    }
    // Restore a call still ringing in this tab from before a page reload.
    // sessionStorage is per tab, so another open tab never joins it; one
    // without an invite id or start time can't be resumed.
    const payload = JSON.parse(activeCall);
    const ringLeftMs = LiveKitWebSocketService.RING_TIMEOUT_MS - (Date.now() - Number(payload.startedAt));
    if (payload.callerId !== this.user.id || !payload.calleeId || !payload.inviteId || !(ringLeftMs > 0)) {
      sessionStorage.removeItem(OUTGOING_CALL_KEY);
      return;
    }
    // Every row's call button runs this; only the first one restores it.
    if (this.liveKitWebSocketService.isTrackingOutgoingCall(payload.inviteId)) {
      return;
    }
    this.liveKitWebSocketService.trackOutgoingCall({ inviteId: payload.inviteId, calleeId: payload.calleeId }, ringLeftMs);
    this.dataService.getOneUser(payload.calleeId).subscribe((res) => {
      this.callModal(res);
    });
  }

  refresh(): boolean {
    return false;
  }

  async call() {
    const calleeId = this.selectedUserId();
    // Only the callee goes up; the server fills in who is calling.
    const inviteId = await this.liveKitWebSocketService.startCall(calleeId);
    if (!inviteId) {
      this.toastr.warning('This user is not available for a call right now');
      return;
    }
    sessionStorage.setItem(OUTGOING_CALL_KEY, JSON.stringify({ callerId: this.user.id, calleeId, inviteId, startedAt: Date.now() }));

    this.dataService.getOneUser(calleeId).subscribe((res) => {
      this.callModal(res);
    });
  }

  private callModal(res) {
    const audio = new Audio('assets/audio/call.mp3');
    audio.loop = true;
    audio.play();

    const dialogRef = this.dialog.open(ModalLiveKit, {
      disableClose: true,
      data: res.body,
    });
    this.liveKitWebSocketService.registerOutgoingCallDialog(dialogRef);
    dialogRef.afterClosed().subscribe((wasAccepted?: boolean) => {
      audio.pause();
      audio.currentTime = 0;
      sessionStorage.removeItem(OUTGOING_CALL_KEY);
      if (wasAccepted) {
        return;
      }
      // No-op if the callee already declined or the invite expired.
      this.liveKitWebSocketService.cancelOutgoingCall();
    });
  }
}
