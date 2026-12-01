import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MatTabsDynamicComponent } from './mat-tabs-dynamic.component';
import { TabDirective } from '../directives/tab.directive';

// A tab left out by an @if shifts the later tabs' positions, so their
// tabIds no longer match their positions (the profile's "API access" tab
// is tabId 4 but sits at position 3 when the days-off tab is hidden).
@Component({
  imports: [MatTabsDynamicComponent, TabDirective],
  template: `
    <app-mat-tabs-dynamic>
      <ng-template appTab tabId="0" name="First"><p class="content">first content</p></ng-template>
      @if (showMiddle) {
        <ng-template appTab tabId="1" name="Middle"><p class="content">middle content</p></ng-template>
      }
      <ng-template appTab tabId="2" name="Last"><p class="content">last content</p></ng-template>
    </app-mat-tabs-dynamic>
  `,
})
class HostComponent {
  showMiddle = false;
}

describe('MatTabsDynamicComponent', () => {
  let fixture: ComponentFixture<HostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent, NoopAnimationsModule],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
  });

  async function settle(): Promise<void> {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await new Promise((resolve) => setTimeout(resolve, 0));
      await fixture.whenStable();
    }
  }

  function shownContent(): string[] {
    return Array.from(fixture.nativeElement.querySelectorAll('.content') as NodeListOf<HTMLElement>)
      .map((el) => el.textContent?.trim() ?? '');
  }

  it('shows the first tab on load', async () => {
    await settle();
    expect(shownContent()).toEqual(['first content']);
  });

  it('shows the selected tab even when its tabId differs from its position', async () => {
    await settle();

    const labels = fixture.nativeElement.querySelectorAll('[role="tab"]') as NodeListOf<HTMLElement>;
    labels[1].click();
    await settle();

    expect(shownContent()).toEqual(['last content']);
  });
});
