import { TestBed } from '@angular/core/testing';
import { BreakpointObserver, BreakpointState } from '@angular/cdk/layout';
import { Subject } from 'rxjs';
import { NAV_COLLAPSED_STORAGE_KEY, ShellStateService } from './shell-state.service';

describe('ShellStateService', () => {
  let breakpoint$: Subject<BreakpointState>;

  function create(): ShellStateService {
    return TestBed.inject(ShellStateService);
  }
  function setHandset(matches: boolean) {
    breakpoint$.next({ matches, breakpoints: {} });
  }

  beforeEach(() => {
    localStorage.clear();
    breakpoint$ = new Subject<BreakpointState>();
    TestBed.configureTestingModule({
      providers: [{ provide: BreakpointObserver, useValue: { observe: () => breakpoint$ } }],
    });
  });

  afterEach(() => jest.restoreAllMocks());

  it('starts with the sidebar expanded on wide screens', () => {
    const shell = create();
    setHandset(false);

    expect(shell.isHandset()).toBeFalse();
    expect(shell.navCollapsed()).toBeFalse();
    expect(shell.sidenavMode()).toBe('side');
    expect(shell.sidenavOpened()).toBeTrue();
  });

  it('toggling on a wide screen collapses the sidebar to a rail and remembers it', () => {
    const shell = create();
    setHandset(false);

    shell.toggleNav();

    expect(shell.navCollapsed()).toBeTrue();
    expect(shell.sidenavOpened()).toBeTrue();
    expect(localStorage.getItem(NAV_COLLAPSED_STORAGE_KEY)).toBe('true');
  });

  it('restores a remembered collapsed sidebar', () => {
    localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, 'true');

    expect(create().navCollapsed()).toBeTrue();
  });

  it('below 960px the sidebar becomes a closed slide-over drawer, shown expanded', () => {
    localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, 'true');
    const shell = create();
    setHandset(true);

    expect(shell.sidenavMode()).toBe('over');
    expect(shell.sidenavOpened()).toBeFalse();
    expect(shell.railMode()).toBeFalse();
  });

  it('toggling on a phone opens and closes the drawer without touching the remembered state', () => {
    const shell = create();
    setHandset(true);

    shell.toggleNav();
    expect(shell.sidenavOpened()).toBeTrue();
    shell.toggleNav();
    expect(shell.sidenavOpened()).toBeFalse();

    expect(shell.navCollapsed()).toBeFalse();
    expect(localStorage.getItem(NAV_COLLAPSED_STORAGE_KEY)).toBeNull();
  });

  it('closes the drawer after navigating on a phone', () => {
    const shell = create();
    setHandset(true);
    shell.toggleNav();

    shell.closeDrawer();

    expect(shell.sidenavOpened()).toBeFalse();
  });

  it('still works when browser storage is unavailable', () => {
    spyOn(Storage.prototype, 'getItem').and.throwError('blocked');
    spyOn(Storage.prototype, 'setItem').and.throwError('blocked');
    const shell = create();
    setHandset(false);

    shell.toggleNav();

    expect(shell.navCollapsed()).toBeTrue();
  });
});
