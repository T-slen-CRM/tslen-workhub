import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { PageHeaderComponent, PageHeaderCrumb } from './page-header.component';

@Component({
  standalone: true,
  imports: [PageHeaderComponent],
  template: `
    <app-page-header [heading]="heading" [description]="description" [breadcrumbs]="crumbs">
      <button pageActions id="add">Add item</button>
      <nav pageTabs id="tabs">tabs</nav>
    </app-page-header>
  `,
})
class HostComponent {
  heading = 'Inventory';
  description: string | undefined = 'Equipment the company owns and who has it.';
  crumbs: PageHeaderCrumb[] = [{ label: 'Admin' }, { label: 'Inventory', link: '/admin/inventory' }];
}

describe('PageHeaderComponent', () => {
  function render(patch: Partial<HostComponent> = {}) {
    TestBed.configureTestingModule({ imports: [HostComponent], providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(HostComponent);
    Object.assign(fixture.componentInstance, patch);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('renders the page title as the one h1', () => {
    const el = render();
    const h1s = el.querySelectorAll('h1');
    expect(h1s.length).toBe(1);
    expect(h1s[0].textContent?.trim()).toBe('Inventory');
  });

  it('renders the description when given and omits it otherwise', () => {
    expect(render().querySelector('.page-header__description')?.textContent).toContain('Equipment');
    TestBed.resetTestingModule();
    expect(render({ description: undefined }).querySelector('.page-header__description')).toBeNull();
  });

  it('renders breadcrumbs as a labelled trail, linking only crumbs that have a link, the last marked current', () => {
    const el = render();
    const nav = el.querySelector('nav[aria-label="Breadcrumb"]');
    const items = Array.from(nav?.querySelectorAll('li') ?? []);
    expect(items.map((li) => li.querySelector('a, span')?.textContent?.trim())).toEqual(['Admin', 'Inventory']);
    expect(items[0].querySelector('a')).toBeNull();
    expect(items[1].querySelector('a')?.getAttribute('aria-current')).toBe('page');
  });

  it('omits the breadcrumb trail when there are no crumbs', () => {
    expect(render({ crumbs: [] }).querySelector('nav[aria-label="Breadcrumb"]')).toBeNull();
  });

  // The deleted breadcrumb set the tab title per page; the page header does now.
  it('sets the browser tab title from the page heading', () => {
    render();
    expect(TestBed.inject(Title).getTitle()).toBe('Inventory | CRM');
  });

  it('projects page actions and tabs into their slots', () => {
    const el = render();
    expect(el.querySelector('.page-header__actions #add')).not.toBeNull();
    expect(el.querySelector('.page-header__tabs #tabs')).not.toBeNull();
  });
});
