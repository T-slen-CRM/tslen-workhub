import { TestBed } from '@angular/core/testing';
import { ProgressbarBootstrapComponent } from './progressbar-bootstrap.component';

describe('ProgressbarBootstrapComponent', () => {
  function render(progressInfos: { name: string; value: number }[]) {
    TestBed.configureTestingModule({ imports: [ProgressbarBootstrapComponent] });
    const fixture = TestBed.createComponent(ProgressbarBootstrapComponent);
    fixture.componentRef.setInput('progressInfos', progressInfos);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  // ADR 0002 / #27: a Material progress bar, not Bootstrap's .progress markup.
  it('renders one labelled Material progress bar per upload', () => {
    const el = render([{ name: 'a.pdf', value: 40 }, { name: 'b.png', value: 100 }]);
    const bars = el.querySelectorAll('mat-progress-bar');
    expect(bars.length).toBe(2);
    expect(bars[0].getAttribute('aria-valuenow')).toBe('40');
    expect(el.textContent).toContain('a.pdf');
    expect(el.textContent).toContain('40%');
    expect(el.querySelector('.progress, .progress-bar')).toBeNull();
  });
});
