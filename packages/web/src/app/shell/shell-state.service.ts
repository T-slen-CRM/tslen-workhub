import { BreakpointObserver } from '@angular/cdk/layout';
import { Injectable, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs/operators';

export const NAV_COLLAPSED_STORAGE_KEY = 'workhub.nav-collapsed';
/** Below this width the sidebar is a slide-over drawer (ADR 0003). */
export const HANDSET_QUERY = '(max-width: 959.98px)';

/** Sidebar state for the app shell: rail collapse on wide screens, drawer on phones. */
@Injectable({ providedIn: 'root' })
export class ShellStateService {
  readonly isHandset = toSignal(
    inject(BreakpointObserver).observe(HANDSET_QUERY).pipe(map((s) => s.matches)),
    { initialValue: false },
  );

  private readonly _navCollapsed = signal(this.readCollapsed());
  private readonly drawerOpen = signal(false);

  /** The remembered wide-screen choice: icon rail (true) or full sidebar. */
  readonly navCollapsed = this._navCollapsed.asReadonly();
  readonly sidenavMode = computed(() => (this.isHandset() ? 'over' : 'side'));
  readonly sidenavOpened = computed(() => (this.isHandset() ? this.drawerOpen() : true));
  /** The drawer always shows labels; only the docked sidebar collapses to a rail. */
  readonly railMode = computed(() => !this.isHandset() && this._navCollapsed());

  toggleNav(): void {
    if (this.isHandset()) {
      this.drawerOpen.update((open) => !open);
      return;
    }
    const collapsed = !this._navCollapsed();
    this._navCollapsed.set(collapsed);
    try {
      localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, String(collapsed));
    } catch {
      // Storage blocked: the choice applies for this session only.
    }
  }

  closeDrawer(): void {
    this.drawerOpen.set(false);
  }

  private readCollapsed(): boolean {
    try {
      return localStorage.getItem(NAV_COLLAPSED_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  }
}
