import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { TranslateModule } from '@ngx-translate/core';
import { AuthenticationService } from '../../services/auth.service';
import { DataService } from '../../services/data.service';
import { UserService } from '../../services/user.service';
import { LanguageService } from '../../language/language.service';
import { ThemePreference, ThemePreferenceService } from '../../services/theme-preference.service';

export const LANGUAGES: readonly { code: string; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'uk', label: 'Українська' },
  { code: 'ru', label: 'Русский' },
  { code: 'fr', label: 'Français' },
  { code: 'es', label: 'Español' },
];

/** Top-bar avatar menu: profile, theme, language, log out. */
@Component({
  selector: 'app-account-menu',
  standalone: true,
  imports: [RouterLink, MatButtonModule, MatDividerModule, MatIconModule, MatMenuModule, TranslateModule],
  templateUrl: './account-menu.component.html',
  styleUrl: './account-menu.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountMenuComponent implements OnInit {
  private readonly auth = inject(AuthenticationService);
  private readonly data = inject(DataService);
  private readonly users = inject(UserService);
  private readonly languageService = inject(LanguageService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly theme = inject(ThemePreferenceService);

  private readonly caller = this.auth.authDataSignal();
  readonly firstName = signal(this.caller.firstName ?? '');
  readonly lastName = signal(this.caller.lastName ?? '');
  readonly displayName = computed(() => `${this.firstName()} ${this.lastName()}`.trim());
  readonly initials = computed(
    () => `${this.firstName().charAt(0)}${this.lastName().charAt(0)}`.toUpperCase() || '?',
  );
  readonly language = signal('en');
  readonly userId = this.caller.id;
  readonly email = this.caller.email;
  readonly avatar = this.caller.avatar;

  readonly languages = LANGUAGES;
  readonly themes: readonly { value: ThemePreference; icon: string; label: string }[] = [
    { value: 'light', icon: 'light_mode', label: 'shell.theme_light' },
    { value: 'dark', icon: 'dark_mode', label: 'shell.theme_dark' },
    { value: 'system', icon: 'contrast', label: 'shell.theme_system' },
  ];

  ngOnInit(): void {
    // Same behaviour as the old nav-right: apply the language saved on the server.
    this.data.getOneUser(this.userId).subscribe({
      next: (res) => this.applyLanguage((res.body as { language?: string })?.language || 'en'),
      error: () => this.applyLanguage('en'),
    });
    // The profile page publishes name edits here.
    this.users.userFirstName.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((v) => v && this.firstName.set(v));
    this.users.userLastName.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((v) => v && this.lastName.set(v));
  }

  setTheme(preference: ThemePreference): void {
    this.theme.setPreference(preference);
  }

  setLanguage(code: string): void {
    this.applyLanguage(code);
  }

  logout(): void {
    this.auth.logout();
    this.router.navigate(['/auth/login']);
  }

  private applyLanguage(code: string): void {
    this.languageService.changeLang(code);
    this.language.set(code);
  }
}
