import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { InfoAlertMessageComponent } from './info-alert-message.component';

describe('InfoAlertMessageComponent', () => {
  function build(message = 'You need to provide permissions to use Google API.') {
    TestBed.configureTestingModule({ imports: [InfoAlertMessageComponent, TranslateModule.forRoot()] });
    const fixture = TestBed.createComponent(InfoAlertMessageComponent);
    fixture.componentRef.setInput('message', message);
    fixture.detectChanges();
    return fixture;
  }

  it('shows the bound message', () => {
    const el = build().nativeElement as HTMLElement;

    expect(el.querySelector('.info-container')?.textContent).toContain('You need to provide permissions');
  });

  // `info_outline` is not a Material Symbols name, so it rendered as a
  // broken glyph next to the message.
  it('uses a Material Symbols icon name', () => {
    const el = build().nativeElement as HTMLElement;

    expect(el.querySelector('.info-icon')?.textContent?.trim()).toBe('info');
  });

  it('labels the close button through translations', () => {
    const el = build().nativeElement as HTMLElement;

    expect(el.querySelector('.info-alert-closebtn')?.getAttribute('aria-label')).toBe('info_alert.dismiss');
  });

  it('hides itself when dismissed', () => {
    const fixture = build();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.info-alert-closebtn')!.click();
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).querySelector('.info-alert')).toBeNull();
  });
});
