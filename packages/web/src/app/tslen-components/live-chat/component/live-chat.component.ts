import {
  Component,
  inject,
  Signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { LiveChatService } from '../live-chat.service';
import { UserGeneralData } from '../../../interfaces/userConfig';
import { MatButtonModule } from '@angular/material/button';
import { MatInputModule } from '@angular/material/input';
import { CallButtonRendererComponent } from '../../../components/callButton/buttonRender.component';
import { AuthenticationService } from '../../../services/auth.service';
import { ChatComponent } from '../../../pages/chat/chat.component';

@Component({
  selector: 'app-live-chat',
  imports: [
    MatButtonModule,
    MatInputModule,
    CallButtonRendererComponent,
    ChatComponent,
  ],
  templateUrl: './live-chat.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './live-chat.component.scss',
})
export class LiveChatComponent {
  public selectedChatId: Signal<UserGeneralData>;
  private liveChatService = inject(LiveChatService);
  protected localUserData = inject(AuthenticationService).authDataSignal;
  constructor() {
    this.selectedChatId = this.liveChatService.getSelectedChatId();
  }
}
