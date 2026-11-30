import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslateModule } from '@ngx-translate/core';
import { ShellNavGroup } from '../shell-navigation';

/** The shell's left navigation: grouped links, collapsible to an icon rail. */
@Component({
  selector: 'app-shell-nav',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, MatIconModule, MatTooltipModule, TranslateModule],
  templateUrl: './shell-nav.component.html',
  styleUrl: './shell-nav.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShellNavComponent {
  readonly groups = input.required<readonly ShellNavGroup[]>();
  /** Icon-only rail: labels hidden, names moved to aria-label and a tooltip. */
  readonly rail = input(false);
  /** Counts to show next to items, keyed by item id (e.g. open Pending requests). */
  readonly badges = input<Record<string, number | null>>({});
  readonly navigate = output<void>();
}
