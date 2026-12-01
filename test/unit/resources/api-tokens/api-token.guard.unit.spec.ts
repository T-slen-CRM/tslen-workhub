import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ApiTokenScope } from '@tslen-workhub/shared';
import { ApiTokenGuard } from '../../../../src/resources/api-tokens/guards/api-token.guard';
import { ApiTokensRepository } from '../../../../src/resources/api-tokens/api-tokens.repository';
import { ApiToken } from '../../../../src/resources/api-tokens/entities/api-token.entity';
import { Users } from '../../../../src/resources/users/entities/users.entity';
import { hashApiToken } from '../../../../src/resources/api-tokens/utils/hash-token';

describe('ApiTokenGuard', () => {
    let guard: ApiTokenGuard;
    let repository: jest.Mocked<Pick<ApiTokensRepository, 'findByTokenHash' | 'touchLastUsed' | 'isAgentAccessOn'>>;

    beforeEach(() => {
        repository = {
            findByTokenHash: jest.fn(),
            touchLastUsed: jest.fn().mockResolvedValue(undefined),
            isAgentAccessOn: jest.fn().mockResolvedValue(true),
        };
        guard = new ApiTokenGuard(repository as unknown as ApiTokensRepository);
    });

    const bearer = 'Bearer ' + 'a'.repeat(64);
    const activeOwner = { id: 7, companyId: 3, isActive: 1, lastDayInCompany: null } as unknown as Users;

    function tokenRow (overrides: Partial<ApiToken> = {}): ApiToken {
        return {
            id: 1,
            scope: ApiTokenScope.ReadWrite,
            expiresAt: null,
            revokedAt: null,
            user: activeOwner,
            ...overrides,
        } as ApiToken;
    }

    function contextWithAuthHeader (authorization?: string, method = 'GET'): ExecutionContext {
        const request: Record<string, unknown> = { method, headers: { authorization } };
        return {
            switchToHttp: () => ({ getRequest: () => request }),
        } as unknown as ExecutionContext;
    }

    it('sets request.user to the token owner for a valid token', async () => {
        const plaintext = 'a'.repeat(64);
        const apiToken = tokenRow();
        repository.findByTokenHash.mockResolvedValue(apiToken);
        const request: Record<string, unknown> = { method: 'GET', headers: { authorization: `Bearer ${plaintext}` } };
        const context = { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;

        const result = await guard.canActivate(context);

        expect(result).toBe(true);
        expect(request.user).toBe(apiToken.user);
        expect(repository.findByTokenHash).toHaveBeenCalledWith(hashApiToken(plaintext));
    });

    it('updates lastUsedAt for a valid token', async () => {
        const apiToken = tokenRow({ id: 42 });
        repository.findByTokenHash.mockResolvedValue(apiToken);
        const context = contextWithAuthHeader('Bearer ' + 'a'.repeat(64));

        await guard.canActivate(context);

        expect(repository.touchLastUsed).toHaveBeenCalledWith(42);
    });

    it('rejects a missing Authorization header', async () => {
        const context = contextWithAuthHeader(undefined);

        await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
    });

    it('rejects a header that is not a Bearer token', async () => {
        const context = contextWithAuthHeader('Basic somevalue');

        await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
    });

    it('rejects an unknown token', async () => {
        repository.findByTokenHash.mockResolvedValue(null);
        const context = contextWithAuthHeader('Bearer ' + 'a'.repeat(64));

        await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
    });

    it('rejects a revoked token with 401', async () => {
        repository.findByTokenHash.mockResolvedValue(tokenRow({ revokedAt: new Date('2026-01-01') }));

        await expect(guard.canActivate(contextWithAuthHeader(bearer))).rejects.toThrow(UnauthorizedException);
        expect(repository.touchLastUsed).not.toHaveBeenCalled();
    });

    it('rejects an expired token with 401', async () => {
        repository.findByTokenHash.mockResolvedValue(tokenRow({ expiresAt: new Date(Date.now() - 1000) }));

        await expect(guard.canActivate(contextWithAuthHeader(bearer))).rejects.toThrow(UnauthorizedException);
    });

    it('accepts a token that has not expired yet', async () => {
        repository.findByTokenHash.mockResolvedValue(tokenRow({ expiresAt: new Date(Date.now() + 60_000) }));

        await expect(guard.canActivate(contextWithAuthHeader(bearer))).resolves.toBe(true);
    });

    it('rejects a token whose owner was deactivated with 401', async () => {
        const owner = { ...activeOwner, isActive: 0 } as unknown as Users;
        repository.findByTokenHash.mockResolvedValue(tokenRow({ user: owner }));

        await expect(guard.canActivate(contextWithAuthHeader(bearer))).rejects.toThrow(UnauthorizedException);
    });

    it('rejects a token whose owner has left the Company with 401', async () => {
        const owner = { ...activeOwner, lastDayInCompany: new Date(Date.now() - 86_400_000) } as unknown as Users;
        repository.findByTokenHash.mockResolvedValue(tokenRow({ user: owner }));

        await expect(guard.canActivate(contextWithAuthHeader(bearer))).rejects.toThrow(UnauthorizedException);
    });

    it.each(['GET', 'HEAD', 'OPTIONS'])('lets a read-only token %s', async (method) => {
        repository.findByTokenHash.mockResolvedValue(tokenRow({ scope: ApiTokenScope.ReadOnly }));

        await expect(guard.canActivate(contextWithAuthHeader(bearer, method))).resolves.toBe(true);
    });

    it.each(['POST', 'PUT', 'PATCH'])('refuses a read-only token on %s with 403', async (method) => {
        repository.findByTokenHash.mockResolvedValue(tokenRow({ scope: ApiTokenScope.ReadOnly }));

        await expect(guard.canActivate(contextWithAuthHeader(bearer, method))).rejects.toThrow(ForbiddenException);
    });

    it.each(['POST', 'PUT', 'PATCH'])('lets a read-write token %s', async (method) => {
        repository.findByTokenHash.mockResolvedValue(tokenRow({ scope: ApiTokenScope.ReadWrite }));

        await expect(guard.canActivate(contextWithAuthHeader(bearer, method))).resolves.toBe(true);
    });

    it.each([ApiTokenScope.ReadOnly, ApiTokenScope.ReadWrite])('refuses any DELETE for a %s token with 403', async (scope) => {
        repository.findByTokenHash.mockResolvedValue(tokenRow({ scope }));

        await expect(guard.canActivate(contextWithAuthHeader(bearer, 'DELETE'))).rejects.toThrow(ForbiddenException);
    });

    describe('Agent access switch of the owner\'s Company', () => {
        it('checks the switch of the token owner\'s own Company', async () => {
            repository.findByTokenHash.mockResolvedValue(tokenRow());

            await guard.canActivate(contextWithAuthHeader(bearer));

            expect(repository.isAgentAccessOn).toHaveBeenCalledWith(3);
        });

        it('refuses every token while the Company has Agent access off: 403', async () => {
            repository.findByTokenHash.mockResolvedValue(tokenRow());
            repository.isAgentAccessOn.mockResolvedValue(false);

            await expect(guard.canActivate(contextWithAuthHeader(bearer))).rejects.toThrow(ForbiddenException);
            expect(repository.touchLastUsed).not.toHaveBeenCalled();
        });

        it('refuses a token whose owner has no Company: 403', async () => {
            repository.findByTokenHash.mockResolvedValue(tokenRow({ user: { ...activeOwner, companyId: null } as unknown as Users }));

            await expect(guard.canActivate(contextWithAuthHeader(bearer))).rejects.toThrow(ForbiddenException);
            expect(repository.isAgentAccessOn).not.toHaveBeenCalled();
        });

        it('still answers 401, not 403, for a revoked token of a Company with Agent access off', async () => {
            repository.findByTokenHash.mockResolvedValue(tokenRow({ revokedAt: new Date() }));
            repository.isAgentAccessOn.mockResolvedValue(false);

            await expect(guard.canActivate(contextWithAuthHeader(bearer))).rejects.toThrow(UnauthorizedException);
        });
    });

    it('exposes the token (id and name only) on the request, so the audit log can name the Agent', async () => {
        repository.findByTokenHash.mockResolvedValue(tokenRow({ id: 42, name: 'Claude Code', token: 'stored-hash' } as Partial<ApiToken>));
        const request: Record<string, unknown> = { method: 'GET', headers: { authorization: bearer } };
        const context = { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;

        await guard.canActivate(context);

        expect(request.apiToken).toEqual({ id: 42, name: 'Claude Code' });
    });
});
