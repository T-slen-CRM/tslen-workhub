import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Role } from '@tslen-workhub/shared';
import {
    HandshakeAuthError,
    SocketAuthenticator,
} from '../../../../src/common/access/socket-authenticator.service';
import { CallerService } from '../../../../src/common/access/caller.service';
import { Caller } from '../../../../src/common/access/access.types';

function socket (auth: Record<string, unknown> = {}, query: Record<string, unknown> = {}) {
    return {
        handshake: { auth, query, headers: {} },
        data: {} as Record<string, unknown>,
        emit: jest.fn(),
        disconnect: jest.fn(),
    };
}

describe('SocketAuthenticator', () => {
    const caller: Caller = { id: 12, role: Role.User, companyId: 1, email: 'user@example.com' };
    let jwt: { verifyAsync: jest.Mock };
    let callers: { load: jest.Mock };
    let auth: SocketAuthenticator;

    beforeEach(() => {
        jwt = { verifyAsync: jest.fn() };
        callers = { load: jest.fn() };
        const config = { get: jest.fn().mockReturnValue('secret') };
        auth = new SocketAuthenticator(
            jwt as unknown as JwtService,
            config as unknown as ConfigService,
            callers as unknown as CallerService,
        );
    });

    describe('authenticate', () => {
        it('refuses a socket without a token, without verifying anything', async () => {
            await expect(auth.authenticate(socket() as never)).rejects.toBeInstanceOf(HandshakeAuthError);
            expect(jwt.verifyAsync).not.toHaveBeenCalled();
        });

        it('refuses a token that does not verify', async () => {
            jwt.verifyAsync.mockRejectedValue(new Error('invalid signature'));
            await expect(auth.authenticate(socket({ token: 'bad' }) as never)).rejects.toBeInstanceOf(HandshakeAuthError);
            expect(jwt.verifyAsync).toHaveBeenCalledWith('bad', { secret: 'secret' });
        });

        it('refuses a valid token of a user who is no longer active', async () => {
            jwt.verifyAsync.mockResolvedValue({ user: { id: 12 } });
            callers.load.mockResolvedValue(null);
            await expect(auth.authenticate(socket({ token: 't' }) as never)).rejects.toBeInstanceOf(HandshakeAuthError);
        });

        it('returns the fresh caller, ignoring any user id in the query', async () => {
            jwt.verifyAsync.mockResolvedValue({ user: { id: 12 } });
            callers.load.mockResolvedValue(caller);
            await expect(auth.authenticate(socket({ token: 't' }, { userId: '99' }) as never)).resolves.toEqual(caller);
            expect(callers.load).toHaveBeenCalledWith(12);
        });

        it('refuses the Superadmin when a Company is required', async () => {
            jwt.verifyAsync.mockResolvedValue({ user: { id: 1 } });
            callers.load.mockResolvedValue({ id: 1, role: Role.Superadmin, companyId: null, email: 'ops@example.com' });
            await expect(auth.authenticate(socket({ token: 't' }) as never, { requireCompany: true }))
                .rejects.toBeInstanceOf(HandshakeAuthError);
        });

        it('lets the Superadmin through when no Company is required', async () => {
            const superadmin = { id: 1, role: Role.Superadmin, companyId: null, email: 'ops@example.com' };
            jwt.verifyAsync.mockResolvedValue({ user: { id: 1 } });
            callers.load.mockResolvedValue(superadmin);
            await expect(auth.authenticate(socket({ token: 't' }) as never)).resolves.toEqual(superadmin);
        });
    });

    describe('reject', () => {
        it('emits auth_error for a refused handshake, then disconnects', () => {
            const s = socket();
            auth.reject(s as never, new HandshakeAuthError());
            expect(s.emit).toHaveBeenCalledWith('auth_error', { reason: 'unauthorized' });
            expect(s.disconnect).toHaveBeenCalledWith(true);
        });

        it('emits connect_failed for any other error, then disconnects', () => {
            const s = socket();
            auth.reject(s as never, new Error('db down'));
            expect(s.emit).toHaveBeenCalledWith('connect_failed', { reason: 'server_error' });
            expect(s.emit).not.toHaveBeenCalledWith('auth_error', expect.anything());
            expect(s.disconnect).toHaveBeenCalledWith(true);
        });

        it('still disconnects when emitting throws', () => {
            const s = socket();
            s.emit.mockImplementation(() => { throw new Error('closed'); });
            expect(() => auth.reject(s as never, new Error('x'))).toThrow();
            expect(s.disconnect).toHaveBeenCalledWith(true);
        });
    });
});
