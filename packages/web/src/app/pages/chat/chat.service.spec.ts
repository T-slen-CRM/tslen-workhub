import { ChatService } from './chat.service';
import { ConfigurationService } from '../../services/ConfigurationService';

function createFakeSocket () {
  const handlers: Record<string, (...args: unknown[]) => void> = {};
  return {
    connected: true,
    on: jasmine.createSpy('on').and.callFake((event: string, cb: (...args: unknown[]) => void) => {
      handlers[event] = cb;
    }),
    emitServerEvent: (event: string, ...args: unknown[]) => handlers[event]?.(...args),
    disconnect: jasmine.createSpy('disconnect'),
    removeAllListeners: jasmine.createSpy('removeAllListeners').and.callFake(() => {
      Object.keys(handlers).forEach((key) => delete handlers[key]);
    }),
    emit: jasmine.createSpy('emit'),
    connect: jasmine.createSpy('connect'),
  };
}

describe('ChatService', () => {
  let service: ChatService;
  let fakeConfigService: ConfigurationService;

  beforeEach(() => {
    fakeConfigService = { getApiHost: () => 'http://localhost' } as ConfigurationService;
    service = new ChatService(fakeConfigService);
  });

  it('stops the previous connection from delivering messages once a new one is opened for the same peer', () => {
    const firstSocket = createFakeSocket();
    const secondSocket = createFakeSocket();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const createSocketSpy = spyOn<any>(service, 'createSocket')
      .and.returnValues(firstSocket, secondSocket);

    service.listenForEvents(7);
    service.listenForEvents(7); // e.g. component re-runs listenForEvents for the same peer

    expect(createSocketSpy).toHaveBeenCalledTimes(2);

    const received: unknown[] = [];
    service.getMessages().subscribe((message) => received.push(message));

    // Both sockets are still "connected" from the server's point of view unless the first was torn down.
    firstSocket.emitServerEvent('message', { content: 'hello' });
    secondSocket.emitServerEvent('message', { content: 'hello' });

    expect(received.length).toBe(1);
  });

  describe('handshake and messages', () => {
    let socket: ReturnType<typeof createFakeSocket>;
    let createSocketSpy: jasmine.Spy;

    beforeEach(() => {
      localStorage.setItem('jwtToken', 'jwt-abc');
      socket = createFakeSocket();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      createSocketSpy = spyOn<any>(service, 'createSocket').and.returnValue(socket);
    });

    afterEach(() => {
      localStorage.removeItem('jwtToken');
      jest.useRealTimers();
    });

    it('connects to /chat with the JWT and the peer id in the handshake auth, and no query', () => {
      service.listenForEvents(7);

      const [url, options] = createSocketSpy.calls.mostRecent().args;
      expect(url).toBe('http://localhost/chat');
      expect(options.auth).toEqual({ token: 'jwt-abc', peerId: 7 });
      expect(options.query).toBeUndefined();
      expect(options.extraHeaders).toBeUndefined();
    });

    it('sends only the message content; the server derives the room', () => {
      service.listenForEvents(7);

      service.sendMessage('hello');

      expect(socket.emit).toHaveBeenCalledWith('sendMessage', { content: 'hello' });
    });

    it('surfaces a refused handshake and keeps that message over the disconnect that follows', () => {
      const errors: string[] = [];
      service.getErrors().subscribe((error) => errors.push(error));
      service.listenForEvents(7);

      socket.emitServerEvent('auth_error', { reason: 'unauthorized' });
      socket.emitServerEvent('disconnect', 'io server disconnect');

      expect(errors.length).toBe(1);
      expect(errors[0]).toContain('not allowed');
    });

    it('surfaces a server-side handshake failure', () => {
      const errors: string[] = [];
      service.getErrors().subscribe((error) => errors.push(error));
      service.listenForEvents(7);

      socket.emitServerEvent('connect_failed', { reason: 'server_error' });

      expect(errors.length).toBe(1);
      expect(errors[0]).toContain('server error');
    });

    it('surfaces an undelivered message when the server answers with an exception', () => {
      const errors: string[] = [];
      service.getErrors().subscribe((error) => errors.push(error));
      service.listenForEvents(7);

      socket.emitServerEvent('exception', { status: 403, message: 'Forbidden' });

      expect(errors.length).toBe(1);
      expect(errors[0]).toContain('not delivered');
    });

    it.each([
      ['the peer can no longer receive', { status: 403, message: 'Forbidden' }, 'not delivered'],
      ['the sender lost access', 'Unauthorized', 'no longer allowed to send'],
      ['the sender lost access (object form)', { status: 'error', message: 'Unauthorized' }, 'no longer allowed to send'],
      ['anything else', { status: 'error', message: 'Internal server error' }, 'could not be sent'],
    ])('explains an exception when %s', (_label, payload, text) => {
      const errors: string[] = [];
      service.getErrors().subscribe((error) => errors.push(error));
      service.listenForEvents(7);

      socket.emitServerEvent('exception', payload);

      expect(errors).toEqual([expect.stringContaining(text)]);
    });

    describe('reconnect after the server drops the chat (an access change)', () => {
      beforeEach(() => jest.useFakeTimers());

      it('reconnects with a backoff, and the handshake re-checks both users', () => {
        service.listenForEvents(7);

        socket.emitServerEvent('disconnect', 'io server disconnect');
        jest.advanceTimersByTime(999);
        expect(socket.connect).not.toHaveBeenCalled();
        jest.advanceTimersByTime(1);
        expect(socket.connect).toHaveBeenCalledTimes(1);

        socket.emitServerEvent('disconnect', 'io server disconnect');
        jest.advanceTimersByTime(2000);
        expect(socket.connect).toHaveBeenCalledTimes(2);
      });

      it('gives up after 5 attempts in a row', () => {
        service.listenForEvents(7);
        for (let i = 0; i < 7; i++) {
          socket.emitServerEvent('disconnect', 'io server disconnect');
          jest.advanceTimersByTime(60_000);
        }
        expect(socket.connect).toHaveBeenCalledTimes(5);
      });

      it('never retries a refused handshake', () => {
        service.listenForEvents(7);

        socket.emitServerEvent('auth_error', { reason: 'unauthorized' });
        socket.emitServerEvent('disconnect', 'io server disconnect');
        jest.advanceTimersByTime(60_000);

        expect(socket.connect).not.toHaveBeenCalled();
      });

      it('retries after a server-side failure, keeping its message', () => {
        const errors: string[] = [];
        service.getErrors().subscribe((error) => errors.push(error));
        service.listenForEvents(7);

        socket.emitServerEvent('connect_failed', { reason: 'server_error' });
        socket.emitServerEvent('disconnect', 'io server disconnect');
        jest.advanceTimersByTime(1000);

        expect(socket.connect).toHaveBeenCalledTimes(1);
        expect(errors).toEqual([expect.stringContaining('server error')]);
      });

      it('does not reconnect a chat the client closed itself', () => {
        service.listenForEvents(7);

        socket.emitServerEvent('disconnect', 'io client disconnect');
        jest.advanceTimersByTime(60_000);

        expect(socket.connect).not.toHaveBeenCalled();
      });

      it('drops a pending reconnect when another chat is opened', () => {
        service.listenForEvents(7);
        socket.emitServerEvent('disconnect', 'io server disconnect');

        service.listenForEvents(8);
        jest.advanceTimersByTime(60_000);

        expect(socket.connect).not.toHaveBeenCalled();
      });
    });

    it('does not throw on disconnect before any chat was opened', () => {
      expect(() => service.disconnect()).not.toThrow();
    });
  });
});
