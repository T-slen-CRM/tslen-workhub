import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { ApiTokenScope } from '@tslen-workhub/shared';
import { ApiTokensRepository } from '../api-tokens.repository';
import { ApiToken } from '../entities/api-token.entity';
import { hashApiToken } from '../utils/hash-token';
import { isUserActive } from '../../users/utils/active-user-condition.util';

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Authenticates the external API by API token. The request then acts as
 * the token's owner (ADR 0004).
 * - 401: no token, unknown, revoked or expired, or the owner is no
 *   longer an Active user.
 * - 403: the owner's Company has Agent access off (or the owner has no
 *   Company), any DELETE whatever the scope (no token can delete
 *   anything), or a write with a read-only token.
 */
@Injectable()
export class ApiTokenGuard implements CanActivate {
    constructor (private readonly apiTokensRepository: ApiTokensRepository) {}

    async canActivate (context: ExecutionContext): Promise<boolean> {
        const request = context.switchToHttp().getRequest<Request>();
        const token = this.extractTokenFromHeader(request);
        if (!token) {
            throw new UnauthorizedException();
        }

        const apiToken = await this.apiTokensRepository.findByTokenHash(hashApiToken(token));
        if (!apiToken || !this.isUsable(apiToken)) {
            throw new UnauthorizedException();
        }

        const companyId = apiToken.user.companyId;
        if (companyId === null || companyId === undefined || !(await this.apiTokensRepository.isAgentAccessOn(companyId))) {
            throw new ForbiddenException('Agent access is off for this Company');
        }

        const method = (request.method ?? 'GET').toUpperCase();
        if (method === 'DELETE') {
            throw new ForbiddenException('API tokens cannot delete anything');
        }
        if (apiToken.scope === ApiTokenScope.ReadOnly && !READ_METHODS.has(method)) {
            throw new ForbiddenException('This API token is read-only');
        }

        request['user'] = apiToken.user;
        // Read by the audit log middleware to name the Agent (ADR 0004).
        request['apiToken'] = { id: apiToken.id, name: apiToken.name };
        // Fire-and-forget - don't block the request on this write.
        this.apiTokensRepository.touchLastUsed(apiToken.id);

        return true;
    }

    private isUsable (apiToken: ApiToken): boolean {
        if (apiToken.revokedAt) {
            return false;
        }
        if (apiToken.expiresAt && new Date(apiToken.expiresAt) <= new Date()) {
            return false;
        }
        return !!apiToken.user && isUserActive(apiToken.user);
    }

    private extractTokenFromHeader (request: Request): string | undefined {
        const [type, token] = request.headers?.authorization?.split(' ') ?? [];
        return type === 'Bearer' ? token : undefined;
    }
}
