import { INestApplication } from '@nestjs/common/interfaces/nest-application.interface';
import { Test } from '@nestjs/testing/test';
import request = require('supertest');
import { AuthGuard } from '../../src/resources/auth/guards/auth.guard';
import { ExecutionContext } from '@nestjs/common/interfaces/features/execution-context.interface';
import { TestingModule } from '@nestjs/testing/testing-module';
import { mockUser } from '../shared/users';
import { SlackService } from '../../src/common/services/slack/slack.service';
import { TaskProject } from '../../src/resources/task-project/entities/task-project.entity';
import { TaskProjectController } from '../../src/resources/task-project/task-project.controller';
import { TaskProjectService } from '../../src/resources/task-project/task-project.service';
import { TaskProjectRepository } from '../../src/resources/task-project/task-project.repository';
import { ErrorService } from '../../src/common/services/error/error.service';
import { APP_GUARD } from '@nestjs/core';
import { TasksGateway } from '../../src/resources/tasks/gateway/tasks.gateway';

describe('TaskProjectController (e2e)', () => {
    let app: INestApplication;
    const mockedProjects: Partial<TaskProject> = { id: 1, name: 'test1' };
    // What GET /:id returns: the write routes must answer with this reloaded shape.
    const reloadedProject = {
        id: 1,
        name: 'test1',
        projectPhasesRelations: [{ id: 20, projectId: 1, phaseId: 30, orderId: 1, phase: { id: 30, name: 'ToDo' } }],
        taskProjectPermissions: [{ id: 10, projectId: 1, userId: 1, permission: 'admin', user: { id: 1, firstName: 'Test' } }],
    };
    const mockedUserObject = mockUser;
    // What the global AccessGuard resolved for the project; tests flip the member level.
    let memberLevel: 'read' | 'write' | 'admin' | null = 'admin';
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
        req.accessOwner = { companyId: mockedUserObject.companyId, isMember: true, level: memberLevel };
        return true;
    } };
    beforeEach(async () => {
        memberLevel = 'admin';
        const moduleFixture: TestingModule = await Test
            .createTestingModule({
                controllers: [TaskProjectController],
                providers: [TaskProjectService,
                    // Membership changes resync the tasks socket rooms; no socket server here.
                    { provide: TasksGateway, useValue: { resyncProjectRoom: jest.fn() } },
                    {
                        provide: TaskProjectRepository,
                        useValue: {
                            findAll: jest.fn(() => [mockedProjects]),
                            getForCaller: jest.fn(() => [mockedProjects]),
                            loadWriteContext: jest.fn(async (projectId: number | null) => ({
                                projectId,
                                companyUserIds: new Set([mockedUserObject.id, 5]),
                                ownPermissionIds: new Set([10]),
                                storedPermissions: new Map([[10, { userId: 1, permission: 'admin' }]]),
                                ownRelationPhaseIds: new Map([[20, 30]]),
                                linkedPhaseIds: new Set([30]),
                            })),
                            findOne: jest.fn(() => mockedProjects),
                            getOneWithRelations: jest.fn(() => reloadedProject),
                            create: jest.fn(() => mockedProjects),
                            save: jest.fn(() => mockedProjects),
                            update: jest.fn(() => mockedProjects),
                            delete: jest.fn(() => mockedProjects),
                        },
                    },
                    {
                        provide: SlackService,
                        useValue: {
                            send: jest.fn(),
                            sendError: jest.fn(),
                            sendWarning: jest.fn(),
                            sendInfo: jest.fn(),
                        }
                    },
                    ErrorService,
                    // Stands in for the global AccessGuard: sets request.user/caller.
                    { provide: APP_GUARD, useValue: mockedAuthGuard },
                ],
            })
            .overrideGuard(AuthGuard).useValue(mockedAuthGuard)
            .compile();
        app = moduleFixture.createNestApplication();
        await app.init();
    });

    afterAll(async () => {
        await app.close(); // Properly close the NestJS application
    });

    it('should be defined', () => {
        expect(app).toBeDefined();
    });

    it('/task-project (GET)', async () => {
        await request(app.getHttpServer())
            .get('/task-project')
            .expect(200)
            .expect(({ body }) => {
                expect(body).toEqual([mockedProjects]);
            });
    });
    it('/task-project/:id (GET)', async () => {
        await request(app.getHttpServer())
            .get('/task-project/1')
            .expect(200)
            .expect(({ body }) => {
                expect(body).toEqual(reloadedProject);
            });
    });
    it('/task-project (POST)', async () => {
        await request(app.getHttpServer())
            .post('/task-project')
            .send({ name: 'test1', companyId: 999 })
            .expect(201)
            .expect(({ body }) => {
                expect(body).toEqual(reloadedProject);
            });
        const repository = app.get(TaskProjectRepository);
        expect(repository.create).toHaveBeenCalledWith(expect.objectContaining({
            name: 'test1',
            companyId: mockedUserObject.companyId,
            taskProjectPermissions: [{ userId: mockedUserObject.id, permission: 'admin' }],
        }));
    });
    it('/task-project/:id (PATCH)', async () => {
        await request(app.getHttpServer())
            .patch('/task-project/1')
            .send({ name: 'test1', projectPhasesRelations: [{ id: 20, orderId: 1, phase: { id: 30 } }] })
            .expect(200)
            .expect(({ body }) => {
                // The sort dialog reads projectPhasesRelations[].phase.id; the members list reads permission.user.
                expect(body).toEqual(reloadedProject);
                expect(body.projectPhasesRelations[0].phase.id).toBe(30);
                expect(body.taskProjectPermissions[0].user.id).toBe(1);
            });
    });
    it('/task-project/:id (PATCH) with another project\'s permission row → 403, nothing saved', async () => {
        await request(app.getHttpServer())
            .patch('/task-project/1')
            .send({ name: 'test1', taskProjectPermissions: [{ id: 99, userId: 5, permission: 'admin' }] })
            .expect(403);
        expect(app.get(TaskProjectRepository).save).not.toHaveBeenCalled();
    });
    it('/task-project/:id (PATCH) drops top-level and nested phase tasks before saving', async () => {
        await request(app.getHttpServer())
            .patch('/task-project/1')
            .send({ name: 'test1', tasks: [{ id: 500 }], phases: [{ name: 'New', tasks: [{ id: 501 }] }] })
            .expect(200);
        const saved = (app.get(TaskProjectRepository).save as jest.Mock).mock.calls[0][0];
        expect(saved.tasks).toBeUndefined();
        expect(saved.phases).toEqual([{ name: 'New' }]);
    });
    describe('/task-project/:id (PATCH) as a write member', () => {
        const reorder = { projectPhasesRelations: [{ id: 20, orderId: 4, phaseId: 30, phase: { id: 30 } }] };
        beforeEach(() => {
            memberLevel = 'write';
        });
        it('reorders the phases → 200 and saves the order', async () => {
            await request(app.getHttpServer()).patch('/task-project/1').send(reorder).expect(200);
            expect(app.get(TaskProjectRepository).save).toHaveBeenCalledWith(expect.objectContaining({
                projectPhasesRelations: [{ id: 20, phaseId: 30, projectId: 1, orderId: 4 }],
            }));
        });
        it('sends the whole object unchanged except the order → 200', async () => {
            await request(app.getHttpServer()).patch('/task-project/1')
                .send({ ...reloadedProject, ...reorder }).expect(200);
        });
        it('renames → 403, nothing saved', async () => {
            await request(app.getHttpServer()).patch('/task-project/1').send({ name: 'renamed', ...reorder }).expect(403);
            expect(app.get(TaskProjectRepository).save).not.toHaveBeenCalled();
        });
        it('adds a member → 403, nothing saved', async () => {
            await request(app.getHttpServer()).patch('/task-project/1')
                .send({ taskProjectPermissions: [{ id: 10, userId: 1, permission: 'admin' }, { userId: 5, permission: 'read' }] })
                .expect(403);
            expect(app.get(TaskProjectRepository).save).not.toHaveBeenCalled();
        });
    });
    it('/task-project (POST) with a permission user of another company → 403, nothing saved', async () => {
        await request(app.getHttpServer())
            .post('/task-project')
            .send({ name: 'test1', taskProjectPermissions: [{ userId: 99, permission: 'read' }] })
            .expect(403);
        expect(app.get(TaskProjectRepository).create).not.toHaveBeenCalled();
    });
    it('/task-project/:id (DELETE)', async () => {
        await request(app.getHttpServer())
            .delete('/task-project/1')
            .expect(200)
            .expect(({ body }) => {
                expect(body).toEqual(mockedProjects);
            });
    });
});
