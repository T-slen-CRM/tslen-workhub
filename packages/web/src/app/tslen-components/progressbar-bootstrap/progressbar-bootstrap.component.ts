import { Component, ChangeDetectionStrategy, input } from '@angular/core';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { IProgressInfo } from './interface/progressbar';

/** Per-file upload progress (Material progress bars; no longer Bootstrap's). */
@Component({
  selector: 'app-progressbar-bootstrap',
  imports: [MatProgressBarModule],
  templateUrl: './progressbar-bootstrap.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./progressbar-bootstrap.component.scss'],
})
export class ProgressbarBootstrapComponent {
  readonly progressInfos = input<IProgressInfo[]>([]);
}
