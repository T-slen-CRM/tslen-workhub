import { Injectable, NotFoundException } from '@nestjs/common';
import { ApiTokenScope } from '@tslen-workhub/shared';
import { BaseAbstractService } from '../../common/services/base/base.abstract.service';
import { ApiTokensRepository } from './api-tokens.repository';
import { ApiToken } from './entities/api-token.entity';
import { Users } from '../users/entities/users.entity';
import { generateApiToken } from './utils/hash-token';
import { CreateApiTokenDto } from './dto/create-api-token.dto';

const DAY_MS = 86_400_000;

export interface ApiTokenSummary {
    id: number;
    name: string;
    scope: ApiTokenScope;
    createdAt: Date;
    lastUsedAt: Date | null;
    expiresAt: Date | null;
    revokedAt: Date | null;
}

export interface ApiTokenCreated {
    id: number;
    name: string;
    token: string;
    scope: ApiTokenScope;
    createdAt: Date;
    expiresAt: Date | null;
}

@Injectable()
export class ApiTokensService extends BaseAbstractService<ApiToken> {
    constructor (
        protected readonly repository: ApiTokensRepository
    ) {
        super(repository, null);
        this.currentRepository = repository;
    }

    async createToken (user: Users, options: CreateApiTokenDto): Promise<ApiTokenCreated> {
        const { plaintext, hash } = generateApiToken();
        const scope = options.scope ?? ApiTokenScope.ReadWrite;
        const expiresAt = options.expiresInDays ? new Date(Date.now() + options.expiresInDays * DAY_MS) : null;
        const saved = await this.repository.create({ token: hash, userId: user.id, name: options.name, scope, expiresAt });
        return {
            id: saved.id,
            name: saved.name,
            token: plaintext,
            scope: saved.scope,
            createdAt: saved.createdAt,
            expiresAt: saved.expiresAt,
        };
    }

    async findAllForUser (userId: number): Promise<ApiTokenSummary[]> {
        const tokens = await this.repository.findAllForUser(userId);
        // Never expose the stored hash or the eager `user` relation (which
        // carries the password hash) - this response only needs enough for
        // the caller to tell their own tokens apart.
        return tokens.map((token) => ({
            id: token.id,
            name: token.name,
            scope: token.scope,
            createdAt: token.createdAt,
            lastUsedAt: token.lastUsedAt,
            expiresAt: token.expiresAt,
            revokedAt: token.revokedAt,
        }));
    }

    // Marks the token revoked instead of deleting it: history (audit log,
    // Activity) names the token, so the row has to stay (ADR 0004).
    async revoke (id: number, userId: number): Promise<void> {
        const token = await this.repository.findOne(id);
        if (!token || token.userId !== userId) {
            throw new NotFoundException('API token not found');
        }
        if (token.revokedAt) {
            return;
        }
        await this.repository.markRevoked(id);
    }
}
