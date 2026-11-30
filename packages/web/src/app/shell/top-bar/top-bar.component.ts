import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { AuthenticationService } from '../../services/auth.service';
import { NotificationBellComponent } from '../../tslen-components/notification-bell/notification-bell.component';
import { AccountMenuComponent } from '../account-menu/account-menu.component';
import { ShellStateService } from '../shell-state.service';
import { companyLabel } from '../shell-navigation';

/**
 * Full-width top bar (ADR 0003): menu toggle, logo, read-only Company label,
 * room reserved for global search (not built yet), notifications, account.
 */
@Component({
  selector: 'app-top-bar',
  standalone: true,
  imports: [RouterLink, MatButtonModule, MatIconModule, TranslateModule, NotificationBellComponent, AccountMenuComponent],
  templateUrl: './top-bar.component.html',
  styleUrl: './top-bar.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TopBarComponent {
  protected readonly shell = inject(ShellStateService);
  private readonly caller = inject(AuthenticationService).authDataSignal;

  readonly userId = computed(() => this.caller().id);
  readonly company = computed(() => companyLabel(this.caller()));
  /** Expanded = the full sidebar (wide screens) or an open drawer (phones). */
  readonly navExpanded = computed(() =>
    this.shell.isHandset() ? this.shell.sidenavOpened() : !this.shell.navCollapsed(),
  );
}
