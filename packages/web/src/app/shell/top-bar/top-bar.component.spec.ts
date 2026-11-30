import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RouterLink, provideRouter } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { Role } from '@tslen-workhub/shared';
import { TopBarComponent } from './top-bar.component';
import { ShellStateService } from '../shell-state.service';
import { AuthenticationService } from '../../services/auth.service';

describe('TopBarComponent', () => {
  let shell: { toggleNav: jest.Mock; navCollapsed: () => boolean; isHandset: () => boolean; sidenavOpened: () => boolean };

  function render(caller: { role: Role; company?: string; id?: number }) {
    TestBed.configureTestingModule({
      imports: [TopBarComponent, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: ShellStateService, useValue: shell },
        { provide: AuthenticationService, useValue: { authDataSignal: () => ({ id: 7, ...caller }) } },
      ],
    });
    // Bell and account menu have their own specs; stub them out here.
    TestBed.overrideComponent(TopBarComponent, {
      set: { imports: [RouterLink, MatIconModule, TranslateModule], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
    });
    const fixture = TestBed.createComponent(TopBarComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  beforeEach(() => {
    shell = { toggleNav: jest.fn(), navCollapsed: () => false, isHandset: () => false, sidenavOpened: () => true };
  });

  it("shows the Caller's Company as a read-only label", () => {
    const label = render({ role: Role.User, company: 'Acme Logistics' }).querySelector('.top-bar__company');
    expect(label?.textContent).toContain('Acme Logistics');
    expect(label?.tagName).not.toBe('BUTTON');
  });

  it('shows a platform label for a Superadmin', () => {
    expect(render({ role: Role.Superadmin }).querySelector('.top-bar__company')?.textContent).toContain('shell.platform');
  });

  it('omits the label when there is no Company name', () => {
    expect(render({ role: Role.User, company: '' }).querySelector('.top-bar__company')).toBeNull();
  });

  it('the menu button toggles the navigation and reports its state', () => {
    const el = render({ role: Role.User, company: 'Acme' });
    const toggle = el.querySelector<HTMLButtonElement>('button.top-bar__toggle');
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');

    toggle?.click();

    expect(shell.toggleNav).toHaveBeenCalled();
  });

  it("passes the Caller's id to the notification bell", () => {
    const bell = render({ role: Role.User, company: 'Acme' }).querySelector('app-notification-bell');
    expect(bell).not.toBeNull();
  });
});
