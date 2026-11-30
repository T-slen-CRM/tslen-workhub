import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { ThemeService } from './theme.service';
import { ThemePreferenceService } from './theme-preference.service';
import { DataService } from './data.service';

describe('ThemeService (legacy bridge to ThemePreferenceService)', () => {
  let service: ThemeService;
  let preference: ThemePreferenceService;

  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), { provide: DataService, useValue: {} }],
    });
    service = TestBed.inject(ThemeService);
    preference = TestBed.inject(ThemePreferenceService);
    TestBed.tick();
  });

  afterEach(() => document.body.classList.remove('dark-theme'));

  it('toggling switches the remembered preference between light and dark', () => {
    service.changeThemeColor();
    TestBed.tick();
    expect(preference.preference()).toBe('dark');

    service.changeThemeColor();
    TestBed.tick();
    expect(preference.preference()).toBe('light');
  });

  it('isDarkTheme emits the resolved scheme for legacy subscribers', () => {
    const seen: boolean[] = [];
    service.isDarkTheme.subscribe((v) => seen.push(v));

    preference.setPreference('dark');
    TestBed.tick();

    expect(seen[seen.length - 1]).toBeTrue();
    expect(service.isDarkThemeCheck()).toBeTrue();
  });

  it('setThemeColor sets an explicit preference', () => {
    service.setThemeColor(true);
    TestBed.tick();

    expect(preference.scheme()).toBe('dark');
  });
});
