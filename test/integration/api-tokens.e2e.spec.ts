import { Controller, Delete, INestApplication, UseGuards, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { ApiTokenScope } from '@tslen-workhub/shared';
import { ExternalTasksController } from '../../src/resources/external-tasks/external-tasks.controller';
import { ExternalTasksService } from '../../src/resources/external-tasks/external-tasks.service';
import { ApiTokenGuard } from '../../src/resources/api-tokens/guards/api-token.guard';
import { ApiTokensRepository } from '../../src/resources/api-tokens/api-tokens.repository';
import { ApiToken } from '../../src/resources/api-tokens/entities/api-token.entity';
import { hashApiToken } from '../../src/resources/api-tokens/utils/hash-token';
import { Users } from '../../src/resources/users/entities/users.entity';

// The external API has no DELETE route; this stands in for any future one
// (MCP included) to pin that no token can delete, whatever its scope.
@Controller('external/delete-probe')
@UseGuards(ApiTokenGuard)
class DeleteProbeController {
    @Delete(':id')
    remove (): void {
        return undefined;
    }
}

describe('API tokens on the external API (e2e)', () => {
    let app: INestApplication;
    let tokens: Map<string, ApiToken>;
    const externalTasksService = {
        list: jest.fn().mockResolvedValue([]),
        listProjects: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue({ id: 1 }),
    };

    const activeOwner = { id: 7, isActive: 1, lastDayInCompany: null } as unknown as Users;

    function addToken (plaintext: string, overrides: Partial<ApiToken> = {}): string {
        tokens.set(hashApiToken(plaintext), {
            id: tokens.size + 1,
            scope: ApiTokenScope.ReadWrite,
            expiresAt: null,
            revokedAt: null,
            user: activeOwner,
            ...overrides,
        } as ApiToken);
        return plaintext;
    }

    beforeEach(async () => {
        tokens = new Map();
        jest.clearAllMocks();
        const moduleFixture = await Test.createTestingModule({
            controllers: [ExternalTasksController, DeleteProbeController],
            providers: [
                ApiTokenGuard,
                { provide: ExternalTasksService, useValue: externalTasksService },
                {
                    provide: ApiTokensRepository,
                    useValue: {
                        findByTokenHash: jest.fn(async (hash: string) => tokens.get(hash) ?? null),
                        touchLastUsed: jest.fn().mockResolvedValue(undefined),
                    },
                },
            ],
        }).compile();
        app = moduleFixture.createNestApplication();
        app.useGlobalPipes(new ValidationPipe({ transform: true }));
        await app.init();
    });

    afterEach(async () => {
        await app.close();
    });

    const taskBody = { title: 'From an Agent', projectId: 1, phaseId: 1 };

    it('lets a token made before scopes existed read and write (read-write, no expiry)', async () => {
        const token = addToken('legacy');

        await request(app.getHttpServer()).get('/external/tasks').set('Authorization', `Bearer ${token}`).expect(200);
        await request(app.getHttpServer()).post('/external/tasks').set('Authorization', `Bearer ${token}`).send(taskBody).expect(201);
    });

    it('lets a read-only token read', async () => {
        const token = addToken('ro', { scope: ApiTokenScope.ReadOnly });

        await request(app.getHttpServer()).get('/external/tasks').set('Authorization', `Bearer ${token}`).expect(200);
    });

    it('refuses a write with a read-only token: 403', async () => {
        const token = addToken('ro', { scope: ApiTokenScope.ReadOnly });

        await request(app.getHttpServer()).post('/external/tasks').set('Authorization', `Bearer ${token}`).send(taskBody).expect(403);
        expect(externalTasksService.create).not.toHaveBeenCalled();
    });

    it.each([ApiTokenScope.ReadOnly, ApiTokenScope.ReadWrite])('refuses any delete with a %s token: 403', async (scope) => {
        const token = addToken('t', { scope });

        await request(app.getHttpServer()).delete('/external/delete-probe/1').set('Authorization', `Bearer ${token}`).expect(403);
    });

    it('refuses an unknown token: 401', async () => {
        await request(app.getHttpServer()).get('/external/tasks').set('Authorization', 'Bearer nope').expect(401);
    });

    it('refuses an expired token: 401', async () => {
        const token = addToken('old', { expiresAt: new Date(Date.now() - 1000) });

        await request(app.getHttpServer()).get('/external/tasks').set('Authorization', `Bearer ${token}`).expect(401);
    });

    it('refuses a revoked token: 401', async () => {
        const token = addToken('gone', { revokedAt: new Date() });

        await request(app.getHttpServer()).get('/external/tasks').set('Authorization', `Bearer ${token}`).expect(401);
    });

    it('refuses a token whose owner is no longer an Active user: 401', async () => {
        const token = addToken('left', { user: { ...activeOwner, isActive: 0 } as unknown as Users });

        await request(app.getHttpServer()).get('/external/tasks').set('Authorization', `Bearer ${token}`).expect(401);
        expect(externalTasksService.list).not.toHaveBeenCalled();
    });
});
