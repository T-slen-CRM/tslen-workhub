import { INestApplication } from '@nestjs/common/interfaces/nest-application.interface';
import { Test } from '@nestjs/testing/test';
import request = require('supertest');
import { AuthGuard } from '../../src/resources/auth/guards/auth.guard';
import { ExecutionContext } from '@nestjs/common/interfaces/features/execution-context.interface';
import { TestingModule } from '@nestjs/testing/testing-module';
import { APP_GUARD } from '@nestjs/core';
import { mockUser } from '../shared/users';
import { SlackService } from '../../src/common/services/slack/slack.service';
import { TaskPhaseController } from '../../src/resources/task-phase/task-phase.controller';
import { TaskPhaseService } from '../../src/resources/task-phase/task-phase.service';
import { TaskPhaseRepository } from '../../src/resources/task-phase/task-phase.repository';
import { TaskProjectRepository } from '../../src/resources/task-project/task-project.repository';

describe('TaskPhaseController (e2e)', () => {
    let app: INestApplication;
    let phaseRepository: Record<string, jest.Mock>;
    let projectRepository: Record<string, jest.Mock>;
    const mockedPhase = { id: 1, name: 'test1', tasks: [] };
    const mockedUserObject = mockUser;
    const mockedAuthGuard = { canActivate: (context: ExecutionContext) => {
        const req = context.switchToHttp().getRequest();
        req.user = mockedUserObject;
        // The global AccessGuard (not mounted here) normally sets request.caller.
        req.caller = {
            id: mockedUserObject.id,
            role: mockedUserObject.role,
            companyId: mockedUserObject.companyId,
            email: mockedUserObject.email,
        };
        return true;
    } };
    beforeEach(async () => {
        phaseRepository = {
            findForProjects: jest.fn(async () => [mockedPhase]),
            findOneForProjects: jest.fn(async () => mockedPhase),
            findRelations: jest.fn(async () => [{ id: 20, projectId: 7 }]),
            findOne: jest.fn(async () => mockedPhase),
            create: jest.fn(async (data) => ({ id: 1, ...data })),
            save: jest.fn(async (data) => data),
            delete: jest.fn(async () => ({ affected: 1, raw: [] })),
        };
        projectRepository = {
            findAccessibleProjectIds: jest.fn(async () => [7]),
            findAccessInfo: jest.fn(async (projectId: number) => (projectId === 7
                ? { companyId: mockedUserObject.companyId, isMember: true, level: 'write' }
                : { companyId: mockedUserObject.companyId, isMember: true, level: 'read' })),
        };
        const moduleFixture: TestingModule = await Test
            .createTestingModule({
                controllers: [TaskPhaseController],
                providers: [TaskPhaseService,
                    { provide: TaskPhaseRepository, useValue: phaseRepository },
                    { provide: TaskProjectRepository, useValue: projectRepository },
                    {
                        provide: SlackService,
                        useValue: {
                            send: jest.fn(),
                            sendError: jest.fn(),
                            sendWarning: jest.fn(),
                            sendInfo: jest.fn(),
                        }
                    },
                    // Stands in for the global AccessGuard: sets request.user/caller.
                    { provide: APP_GUARD, useValue: mockedAuthGuard },
                ],
            })
            .overrideGuard(AuthGuard).useValue(mockedAuthGuard)
            .compile();
        app = moduleFixture.createNestApplication();
        await app.init();
    });

    afterEach(async () => {
        await app.close();
    });

    it('should be defined', () => {
        expect(app).toBeDefined();
    });

    it('/task-phase (GET) lists phases of the caller accessible projects', async () => {
        await request(app.getHttpServer())
            .get('/task-phase')
            .expect(200)
            .expect(({ body }) => {
                expect(body).toEqual([mockedPhase]);
            });
        expect(phaseRepository.findForProjects).toHaveBeenCalledWith([7]);
    });

    it('/task-phase (POST) saves only the allowlisted body', async () => {
        await request(app.getHttpServer())
            .post('/task-phase')
            .send({
                name: 'test1',
                tasks: [{ id: 9 }],
                taskProjectId: 99,
                projectPhasesRelations: [{ projectId: 7, orderId: 1, project: { id: 99 } }],
            })
            .expect(201)
            .expect(({ body }) => {
                expect(body).toEqual({ id: 1, name: 'test1', projectPhasesRelations: [{ projectId: 7, orderId: 1 }] });
            });
        expect(phaseRepository.create).toHaveBeenCalledWith({
            name: 'test1',
            projectPhasesRelations: [{ projectId: 7, orderId: 1 }],
        });
    });

    it('/task-phase (POST) without relations is 403', async () => {
        await request(app.getHttpServer())
            .post('/task-phase')
            .send({ name: 'test1' })
            .expect(403);
        expect(phaseRepository.create).not.toHaveBeenCalled();
    });

    it('should update /task-phase/:id (PATCH) and answer with the reloaded phase', async () => {
        await request(app.getHttpServer())
            .patch('/task-phase/1')
            .send({ name: 'test1', tasks: [{ id: 9 }] })
            .expect(200)
            .expect(({ body }) => {
                expect(body).toEqual(mockedPhase);
            });
        expect(phaseRepository.save).toHaveBeenCalledWith({ id: 1, name: 'test1' });
        expect(phaseRepository.findOneForProjects).toHaveBeenCalledWith(1, [7]);
    });

    it('PATCH /task-phase/:id linking a read-only project is 403', async () => {
        await request(app.getHttpServer())
            .patch('/task-phase/1')
            .send({ projectPhasesRelations: [{ id: 20, projectId: 7 }, { projectId: 8 }] })
            .expect(403);
        expect(phaseRepository.save).not.toHaveBeenCalled();
    });

    it('should delete /task-phase/:id (DELETE)', () => {
        return request(app.getHttpServer())
            .delete('/task-phase/1')
            .expect(200)
            .expect(({ body }) => {
                expect(body).toEqual({ affected: 1, raw: [] });
            });
    });
});
