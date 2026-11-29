import { DOCUMENT } from '@angular/common';
import {
  DestroyRef,
  Injectable,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ColorScheme = 'light' | 'dark';

export const THEME_PREFERENCE_STORAGE_KEY = 'workhub.theme-preference';
const PREFERENCES: readonly ThemePreference[] = ['light', 'dark', 'system'];
// Light rather than 'system' until the shell and pages are off the legacy
// dark styles (#22-#26); a dark OS would otherwise drop people onto them.
// Switch this to 'system' with #22.
const DEFAULT_PREFERENCE: ThemePreference = 'light';

/**
 * The user's light/dark/system choice, remembered per browser.
 *
 * Applies the resolved scheme as `color-scheme` on `<html>`, which is what
 * the Material 3 theme's `light-dark()` tokens switch on (see ADR 0002).
 * It also toggles the legacy `body.dark-theme` class, so pages not yet
 * migrated off `custom-dark-theme.scss` keep working until they are.
 */
@Injectable({ providedIn: 'root' })
export class ThemePreferenceService {
  private readonly document = inject(DOCUMENT);
  private readonly osPrefersDark = signal(false);
  private readonly _preference = signal<ThemePreference>(this.readStored());

  readonly preference = this._preference.asReadonly();
  readonly scheme = computed<ColorScheme>(() => {
    const preference = this._preference();
    if (preference === 'system') {
      return this.osPrefersDark() ? 'dark' : 'light';
    }
    return preference;
  });

  constructor() {
    const view = this.document.defaultView;
    const mql = view?.matchMedia?.('(prefers-color-scheme: dark)');
    if (mql) {
      this.osPrefersDark.set(mql.matches);
      const onChange = (e: { matches: boolean }) => this.osPrefersDark.set(e.matches);
      mql.addEventListener('change', onChange);
      inject(DestroyRef).onDestroy(() => mql.removeEventListener('change', onChange));
    }

    effect(() => {
      const scheme = this.scheme();
      this.document.documentElement.style.colorScheme = scheme;
      // For the few rules that need the scheme in a selector (e.g. the logo).
      this.document.documentElement.dataset['colorScheme'] = scheme;
      this.document.body.classList.toggle('dark-theme', scheme === 'dark');
    });
  }

  setPreference(preference: ThemePreference): void {
    this._preference.set(preference);
    try {
      this.document.defaultView?.localStorage.setItem(THEME_PREFERENCE_STORAGE_KEY, preference);
    } catch {
      // Storage blocked (private mode, disabled site data): the choice still
      // applies for this session, it just won't be remembered.
    }
  }

  private readStored(): ThemePreference {
    try {
      const stored = this.document.defaultView?.localStorage.getItem(THEME_PREFERENCE_STORAGE_KEY);
      return PREFERENCES.includes(stored as ThemePreference) ? (stored as ThemePreference) : DEFAULT_PREFERENCE;
    } catch {
      return DEFAULT_PREFERENCE;
    }
  }
}
