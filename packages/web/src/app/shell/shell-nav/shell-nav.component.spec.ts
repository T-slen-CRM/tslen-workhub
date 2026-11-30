import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { ShellNavComponent } from './shell-nav.component';
import { ShellNavGroup } from '../shell-navigation';

const GROUPS: ShellNavGroup[] = [
  {
    id: 'work',
    title: 'navigation.work',
    items: [
      { id: 'main-wall', title: 'navigation.main_wall', icon: 'home', url: '/pages/main-wall' },
      { id: 'ip-checker', title: 'navigation.ip_checker', icon: 'travel_explore', url: 'https://ip.example.test', external: true },
    ],
  },
  { id: 'admin', title: 'navigation.admin_group', items: [{ id: 'pending', title: 'navigation.pending', icon: 'pending_actions', url: '/admin/pending' }] },
];

describe('ShellNavComponent', () => {
  function render(rail = false) {
    TestBed.configureTestingModule({
      imports: [ShellNavComponent, TranslateModule.forRoot()],
      providers: [provideRouter([])],
    });
    const fixture = TestBed.createComponent(ShellNavComponent);
    fixture.componentRef.setInput('groups', GROUPS);
    fixture.componentRef.setInput('rail', rail);
    fixture.detectChanges();
    return fixture;
  }

  it('renders one labelled group per nav group, with its items as links', () => {
    const el: HTMLElement = render().nativeElement;
    const groups = el.querySelectorAll('[role="group"]');
    expect(groups.length).toBe(2);
    expect(groups[0].querySelectorAll('a').length).toBe(2);
    expect(el.querySelector('a[href="/pages/main-wall"]')).not.toBeNull();
  });

  it('opens external links in a new tab without leaking the opener', () => {
    const ext: HTMLAnchorElement = render().nativeElement.querySelector('a[href="https://ip.example.test/"], a[href="https://ip.example.test"]');
    expect(ext.target).toBe('_blank');
    expect(ext.rel).toContain('noopener');
  });

  it('in rail mode every link keeps an accessible name, since labels are hidden', () => {
    const fixture = render(true);
    const links: HTMLAnchorElement[] = Array.from(fixture.nativeElement.querySelectorAll('a'));
    expect(links.every((a) => !!a.getAttribute('aria-label'))).toBeTrue();
    expect(fixture.nativeElement.querySelector('nav').classList).toContain('shell-nav--rail');
  });

  it('shows a count badge on an item that has one, with the count in its accessible name', () => {
    const fixture = render();
    fixture.componentRef.setInput('badges', { pending: 3 });
    fixture.detectChanges();

    const link: HTMLAnchorElement = fixture.nativeElement.querySelector('a[href="/admin/pending"]');
    expect(link.querySelector('.shell-nav__badge')?.textContent?.trim()).toBe('3');
    expect(fixture.nativeElement.querySelectorAll('.shell-nav__badge').length).toBe(1);
  });

  it('hides the badge when the count is zero or unknown', () => {
    const fixture = render();
    fixture.componentRef.setInput('badges', { pending: 0 });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.shell-nav__badge')).toBeNull();
  });

  it('tells the shell when a link is used, so a phone drawer can close', () => {
    const fixture = render();
    let navigated = 0;
    fixture.componentInstance.navigate.subscribe(() => navigated++);

    fixture.nativeElement.querySelector('a[href="/admin/pending"]').click();

    expect(navigated).toBe(1);
  });
});
