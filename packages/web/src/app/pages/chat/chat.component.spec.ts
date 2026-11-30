import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ToastrService } from 'ngx-toastr';
import { Subject, of } from 'rxjs';
import { TranslateModule } from '@ngx-translate/core';

import { ChatComponent } from './chat.component';
import { ChatService } from './chat.service';

describe('ChatComponent', () => {
  let component: ChatComponent;
  let fixture: ComponentFixture<ChatComponent>;
  let chatServiceSpy: jasmine.SpyObj<ChatService>;
  let toastrSpy: jasmine.SpyObj<ToastrService>;
  let messagesSubject: Subject<{ senderId: string; chatRoomId: string; content: string; timestamp: string }>;

  beforeEach(async () => {
    messagesSubject = new Subject();
    chatServiceSpy = jasmine.createSpyObj('ChatService', ['listenForEvents', 'sendMessage', 'connect', 'disconnect']);
    chatServiceSpy.getMessages = jasmine.createSpy().and.returnValue(messagesSubject.asObservable());
    chatServiceSpy.getChatHistory = jasmine.createSpy().and.returnValue(of());
    chatServiceSpy.getConnectedStatus = jasmine.createSpy().and.returnValue(of());
    chatServiceSpy.getErrors = jasmine.createSpy().and.returnValue(of());

    toastrSpy = jasmine.createSpyObj('ToastrService', ['info']);

    await TestBed.configureTestingModule({
      imports: [ChatComponent, TranslateModule.forRoot()],
      providers: [
        { provide: ChatService, useValue: chatServiceSpy },
        { provide: ToastrService, useValue: toastrSpy },
      ],
    })
    .compileComponents();

    fixture = TestBed.createComponent(ChatComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  // The same component is the /pages/chat page and the chat panel embedded
  // in T-slen Meet's live chat; only the page gets a page header (#26).
  it('renders its page header when used as the chat page', () => {
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-page-header')).not.toBeNull();
  });

  it('renders no page header when embedded in another page', () => {
    fixture.componentRef.setInput('embedded', true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-page-header')).toBeNull();
  });

  it('opens exactly one chat connection, for the peer, when the component mounts', () => {
    fixture.componentRef.setInput('peerId', 7);
    fixture.componentRef.setInput('localUserId', 42);

    fixture.detectChanges();
    TestBed.flushEffects();

    expect(chatServiceSpy.listenForEvents.calls.allArgs()).toEqual([[7]]);
  });

  it('never opens a connection with unset input values before the inputs are bound', () => {
    fixture.componentRef.setInput('peerId', 7);
    fixture.componentRef.setInput('localUserId', 42);

    fixture.detectChanges();
    TestBed.flushEffects();

    // Regression: the constructor used to call listenForEvents(...) before
    // Angular applies signal-input bindings, opening a throwaway connection
    // with the inputs still unset. That socket then got torn down
    // mid-handshake by the effect's real call a moment later.
    expect(chatServiceSpy.listenForEvents.calls.count()).toBe(1);
    expect(chatServiceSpy.listenForEvents).not.toHaveBeenCalledWith(0);
    expect(chatServiceSpy.listenForEvents).not.toHaveBeenCalledWith(null);
  });

  it('does not open a connection without a peer', () => {
    fixture.componentRef.setInput('localUserId', 42);

    fixture.detectChanges();
    TestBed.flushEffects();

    expect(chatServiceSpy.listenForEvents).not.toHaveBeenCalled();
  });

  it('sends only the trimmed message content', () => {
    fixture.componentRef.setInput('peerId', 7);
    fixture.componentRef.setInput('localUserId', 42);
    fixture.detectChanges();

    component.newMessageContent = '  hi there  ';
    component.sendMessage();

    expect(chatServiceSpy.sendMessage).toHaveBeenCalledWith('hi there');
    expect(component.newMessageContent).toBe('');
  });

  describe('incoming message notifications', () => {
    beforeEach(() => {
      fixture.componentRef.setInput('peerId', 7);
      fixture.componentRef.setInput('localUserId', 42);
      fixture.componentRef.setInput('senderName', 'Jane Doe');
      fixture.detectChanges();
    });

    function emitMessage (senderId: string, content = 'hi there') {
      messagesSubject.next({ senderId, chatRoomId: 'room-1', content, timestamp: new Date().toISOString() });
    }

    it('shows a toast for a message from someone else while the tab is hidden', () => {
      spyOnProperty(document, 'hidden').and.returnValue(true);

      emitMessage('7');

      expect(toastrSpy.info).toHaveBeenCalledTimes(1);
      expect(toastrSpy.info.calls.mostRecent().args[0]).toContain('hi there');
      expect(toastrSpy.info.calls.mostRecent().args[1]).toBe('Jane Doe');
    });

    it('does not show a toast when the tab is visible', () => {
      spyOnProperty(document, 'hidden').and.returnValue(false);

      emitMessage('7');

      expect(toastrSpy.info).not.toHaveBeenCalled();
    });

    it('does not show a toast for the local user\'s own message', () => {
      spyOnProperty(document, 'hidden').and.returnValue(true);

      emitMessage('42');

      expect(toastrSpy.info).not.toHaveBeenCalled();
    });
  });
});
