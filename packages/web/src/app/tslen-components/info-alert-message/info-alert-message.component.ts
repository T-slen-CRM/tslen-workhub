import { Component, ChangeDetectionStrategy, input, signal } from '@angular/core';

import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-info-alert-message',
  imports: [MatIconModule, TranslateModule],
  templateUrl: './info-alert-message.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./info-alert-message.component.scss'],
})
export class InfoAlertMessageComponent {
  message = input<string>();
  dismissed = signal(false);
}
