import { TestBed } from '@angular/core/testing';
import { DOCUMENT } from '@angular/common';
import {
  THEME_PREFERENCE_STORAGE_KEY,
  ThemePreferenceService,
} from './theme-preference.service';

interface FakeMediaQueryList {
  matches: boolean;
  listeners: ((e: { matches: boolean }) => void)[];
  addEventListener: (type: string, cb: (e: { matches: boolean }) => void) => void;
  removeEventListener: (type: string, cb: (e: { matches: boolean }) => void) => void;
}

describe('ThemePreferenceService', () => {
  let mql: FakeMediaQueryList;
  let doc: Document;

  function osPrefersDark(matches: boolean) {
    mql.matches = matches;
    mql.listeners.forEach((cb) => cb({ matches }));
    TestBed.tick();
  }

  function create(): ThemePreferenceService {
    const service = TestBed.inject(ThemePreferenceService);
    TestBed.tick();
    return service;
  }

  beforeEach(() => {
    localStorage.clear();
    mql = {
      matches: false,
      listeners: [],
      addEventListener: (_t, cb) => mql.listeners.push(cb),
      removeEventListener: (_t, cb) => (mql.listeners = mql.listeners.filter((l) => l !== cb)),
    };
    // jsdom has no matchMedia, so install a controllable fake.
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: () => mql as unknown as MediaQueryList,
    });
    TestBed.configureTestingModule({});
    doc = TestBed.inject(DOCUMENT);
  });

  afterEach(() => {
    // The storage-blocked test spies on Storage.prototype; jest.config has
    // no restoreMocks, so undo it here or it leaks into later tests.
    jest.restoreAllMocks();
    doc.documentElement.style.colorScheme = '';
    doc.body.classList.remove('dark-theme');
  });

  // Follows the OS by default now that every page is on the token-based
  // theme (#26); it defaulted to light while legacy dark styles remained.
  it('defaults to following the system setting', () => {
    mql.matches = true;
    const service = create();

    expect(service.preference()).toBe('system');
    expect(service.scheme()).toBe('dark');
  });

  it('follows the OS when the preference is system, including live changes', () => {
    mql.matches = true;
    const service = create();
    service.setPreference('system');
    TestBed.tick();
    expect(service.scheme()).toBe('dark');

    osPrefersDark(false);

    expect(service.scheme()).toBe('light');
  });

  it('an explicit choice overrides the OS setting', () => {
    mql.matches = true;
    const service = create();

    service.setPreference('light');
    TestBed.tick();

    expect(service.scheme()).toBe('light');
  });

  it('remembers the choice in this browser', () => {
    const service = create();

    service.setPreference('dark');
    TestBed.tick();

    expect(localStorage.getItem(THEME_PREFERENCE_STORAGE_KEY)).toBe('dark');
  });

  it('restores a remembered choice on start', () => {
    localStorage.setItem(THEME_PREFERENCE_STORAGE_KEY, 'dark');

    const service = create();

    expect(service.preference()).toBe('dark');
    expect(service.scheme()).toBe('dark');
  });

  it('ignores an unrecognised stored value', () => {
    localStorage.setItem(THEME_PREFERENCE_STORAGE_KEY, 'purple');

    expect(create().preference()).toBe('system');
  });

  it('still works when browser storage is unavailable', () => {
    spyOn(Storage.prototype, 'getItem').and.throwError('blocked');
    spyOn(Storage.prototype, 'setItem').and.throwError('blocked');
    const service = create();

    service.setPreference('dark');
    TestBed.tick();

    expect(service.scheme()).toBe('dark');
  });

  it('applies the resolved scheme to the document', () => {
    const service = create();

    service.setPreference('dark');
    TestBed.tick();
    expect(doc.documentElement.style.colorScheme).toBe('dark');
    expect(doc.documentElement.dataset['colorScheme']).toBe('dark');
    expect(doc.body.classList.contains('dark-theme')).toBeTrue();

    service.setPreference('light');
    TestBed.tick();
    expect(doc.documentElement.style.colorScheme).toBe('light');
    expect(doc.body.classList.contains('dark-theme')).toBeFalse();
  });
});
