import { TestBed } from '@angular/core/testing';
import { io } from 'socket.io-client';
import { TaskWebSocketService } from './taskWebSocket.service';
import { ConfigurationService } from '../../services/ConfigurationService';

jest.mock('socket.io-client');

describe('TaskWebSocketService', () => {
  let service: TaskWebSocketService;
  let fakeSocket: { on: jasmine.Spy; off: jasmine.Spy; emit: jasmine.Spy; disconnect: jasmine.Spy; connect: jasmine.Spy; auth: { token?: string }; connected: boolean };
  let ioMock: jest.Mock;

  beforeEach(() => {
    fakeSocket = {
      on: jasmine.createSpy('on'),
      off: jasmine.createSpy('off'),
      emit: jasmine.createSpy('emit'),
      disconnect: jasmine.createSpy('disconnect'),
      connect: jasmine.createSpy('connect'),
      auth: { token: 'a-jwt-token' },
      connected: true,
    };
    ioMock = io as unknown as jest.Mock;
    ioMock.mockReturnValue(fakeSocket);
    localStorage.setItem('jwtToken', 'a-jwt-token');

    TestBed.configureTestingModule({
      providers: [
        { provide: ConfigurationService, useValue: { getApiHost: () => 'http://localhost:4004' } },
      ],
    });

    service = TestBed.inject(TaskWebSocketService);
  });

  afterEach(() => {
    localStorage.removeItem('jwtToken');
  });

  it('authenticates the connection via the socket.io auth handshake payload, not a custom header', () => {
    // extraHeaders is unreliable for this: browsers' native WebSocket API has no
    // way to set custom headers once the transport upgrades from polling, so a
    // token sent that way can silently never reach the server. auth.token rides
    // in the handshake payload itself and works over both transports.
    expect(ioMock).toHaveBeenCalledWith('http://localhost:4004/tasks', jasmine.objectContaining({
      auth: { token: jasmine.any(String) },
    }));
    const options = ioMock.mock.calls[0][1];
    expect(options.extraHeaders).toBeUndefined();
  });

  it('does not disconnect the shared socket when one listener unsubscribes (regression: it used to kill every other subscriber\'s connection)', () => {
    const subscription = service.getMessages('update').subscribe();

    subscription.unsubscribe();

    expect(fakeSocket.disconnect).not.toHaveBeenCalled();
  });

  it('removes only its own listener on unsubscribe', () => {
    const subscription = service.getMessages('update').subscribe();
    const registeredHandler = fakeSocket.on.calls.mostRecent().args[1];

    subscription.unsubscribe();

    expect(fakeSocket.off).toHaveBeenCalledWith('update', registeredHandler);
  });

  it('leaves a second, independent subscription on the same event unaffected when the first unsubscribes', () => {
    const first = service.getMessages('update').subscribe();
    const secondReceived: any[] = [];
    service.getMessages('update').subscribe((data) => secondReceived.push(data));

    first.unsubscribe();

    const secondHandler = fakeSocket.on.calls.mostRecent().args[1];
    secondHandler({ id: 1 });

    expect(secondReceived).toEqual([{ id: 1 }]);
  });

  describe('reconnecting after a server-initiated disconnect', () => {
    /** The handler the service registered on the socket for `event`. */
    const handlerFor = (event: string): ((...args: unknown[]) => void) =>
      fakeSocket.on.calls.allArgs().filter(([name]: unknown[]) => name === event).map(([, fn]: unknown[]) => fn)[0] as (...args: unknown[]) => void;
    const serverDisconnect = () => handlerFor('disconnect')('io server disconnect');

    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('reconnects with the token read at reconnect time, not the constructor-time one', () => {
      serverDisconnect();
      localStorage.setItem('jwtToken', 'refreshed-jwt');

      jest.advanceTimersByTime(1000);

      expect(fakeSocket.auth).toEqual({ token: 'refreshed-jwt' });
      expect(fakeSocket.connect).toHaveBeenCalledTimes(1);
    });

    it('backs off 1s, 2s, 4s, 8s, 16s and then gives up after 5 attempts', () => {
      for (const delay of [1000, 2000, 4000, 8000, 16000]) {
        serverDisconnect();
        jest.advanceTimersByTime(delay - 1);
        expect(fakeSocket.connect).toHaveBeenCalledTimes([1000, 2000, 4000, 8000, 16000].indexOf(delay));
        jest.advanceTimersByTime(1);
      }
      expect(fakeSocket.connect).toHaveBeenCalledTimes(5);

      serverDisconnect();
      jest.advanceTimersByTime(60000);

      expect(fakeSocket.connect).toHaveBeenCalledTimes(5);
    });

    it('does not reconnect when there is no token (the user logged out)', () => {
      localStorage.removeItem('jwtToken');

      serverDisconnect();
      jest.advanceTimersByTime(60000);

      expect(fakeSocket.connect).not.toHaveBeenCalled();
    });

    it('does not reconnect when the token disappears during the backoff', () => {
      serverDisconnect();
      localStorage.removeItem('jwtToken');

      jest.advanceTimersByTime(60000);

      expect(fakeSocket.connect).not.toHaveBeenCalled();
    });

    it.each(['io client disconnect', 'transport close', 'ping timeout'])(
      'does not handle a %s disconnect itself (the client library or the user owns it)',
      (reason) => {
        handlerFor('disconnect')(reason);
        jest.advanceTimersByTime(60000);

        expect(fakeSocket.connect).not.toHaveBeenCalled();
      },
    );

    it('does not retry an auth_error rejection while the token is unchanged, but does once it changed', () => {
      handlerFor('auth_error')({ reason: 'unauthorized' });
      serverDisconnect();
      jest.advanceTimersByTime(60000);
      expect(fakeSocket.connect).not.toHaveBeenCalled();

      localStorage.setItem('jwtToken', 'new-jwt');
      serverDisconnect();
      jest.advanceTimersByTime(1000);
      expect(fakeSocket.connect).toHaveBeenCalledTimes(1);
    });

    it('retries after a connect_failed (infrastructure) rejection with the same token', () => {
      handlerFor('connect_failed')({ reason: 'server_error' });
      serverDisconnect();
      jest.advanceTimersByTime(1000);

      expect(fakeSocket.connect).toHaveBeenCalledTimes(1);
    });

    it('resets the attempt budget once a connection has stayed up', () => {
      for (let i = 0; i < 3; i++) {
        serverDisconnect();
        jest.advanceTimersByTime(60000);
      }
      handlerFor('connect')();
      jest.advanceTimersByTime(30000);

      serverDisconnect();
      jest.advanceTimersByTime(1000);

      expect(fakeSocket.connect).toHaveBeenCalledTimes(4);
    });

    it('keeps existing event subscriptions working across a reconnect', () => {
      const received: unknown[] = [];
      service.getMessages('update').subscribe((data) => received.push(data));
      const updateHandler = fakeSocket.on.calls.allArgs().find(([name]: unknown[]) => name === 'update')![1] as (data: unknown) => void;

      serverDisconnect();
      jest.advanceTimersByTime(1000);
      updateHandler({ id: 9 });

      expect(received).toEqual([{ id: 9 }]);
      expect(fakeSocket.off).not.toHaveBeenCalled();
    });
  });
});
