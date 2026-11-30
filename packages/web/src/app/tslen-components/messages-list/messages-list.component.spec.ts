import { TestBed } from '@angular/core/testing';
import { MessagesListComponent } from './messages-list.component';

describe('MessagesListComponent', () => {
  function render(messages: string[]) {
    TestBed.configureTestingModule({ imports: [MessagesListComponent] });
    const fixture = TestBed.createComponent(MessagesListComponent);
    fixture.componentRef.setInput('messages', messages);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('lists the messages in one status notice, without Bootstrap alert classes', () => {
    const el = render(['Uploaded a.pdf', 'Could not upload b.exe']);
    const notice = el.querySelector('[role="status"]');
    expect(notice?.querySelectorAll('li').length).toBe(2);
    expect(el.querySelector('.alert')).toBeNull();
  });

  it('renders nothing when there are no messages', () => {
    expect(render([]).querySelector('[role="status"]')).toBeNull();
  });
});
