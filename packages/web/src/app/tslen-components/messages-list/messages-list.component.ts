import { Component, ChangeDetectionStrategy, input } from '@angular/core';

@Component({
  selector: 'app-messages-list',
  imports: [],
  templateUrl: './messages-list.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./messages-list.component.scss'],
})
export class MessagesListComponent {
  readonly messages = input<string[]>([]);
}
