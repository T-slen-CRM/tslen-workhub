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
import { Role } from '@tslen-workhub/shared';

describe('TaskProjectController (e2e)', () => {
    let app: INestApplication;
    const mockedProjects: Partial<TaskProject> = { id: 1, companyId: mockUser.companyId, name: 'test1', key: 'TES', keyChangeable: true };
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
    let callerRole: Role = mockedUserObject.role;
    // Project keys already used, per Company.
    let takenKeys: Record<number, string[]> = {};
    const mockedAuthGuard = { canActivate: (context: ExecutionContext) => {
        const req = context.switchToHttp().getRequest();
        req.user = mockedUserObject;
        // The global AccessGuard (not mounted here) normally sets request.caller.
        req.caller = {
            id: mockedUserObject.id,
            role: callerRole,
            companyId: mockedUserObject.companyId,
            email: mockedUserObject.email,
        };
        req.accessOwner = { companyId: mockedUserObject.companyId, isMember: true, level: memberLevel };
        return true;
    } };
    beforeEach(async () => {
        memberLevel = 'admin';
        callerRole = mockedUserObject.role;
        takenKeys = {};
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
                            findOne: jest.fn(() => ({ ...mockedProjects })),
                            isKeyTaken: jest.fn(async (companyId: number, key: string) => (takenKeys[companyId] ?? []).includes(key)),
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
            .send({ name: 'test1', key: 'TES', companyId: 999 })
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
            .send({ name: 'test1', key: 'TES', taskProjectPermissions: [{ userId: 99, permission: 'read' }] })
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
    describe('Project keys', () => {
        const repository = () => app.get(TaskProjectRepository) as unknown as Record<string, jest.Mock>;

        it('POST without a key → 400, nothing saved', async () => {
            await request(app.getHttpServer()).post('/task-project').send({ name: 'test1' }).expect(400);
            expect(repository().create).not.toHaveBeenCalled();
        });

        it.each(['W', 'WEBSITE', 'W3B', 'WÉB'])('POST with the invalid key %s → 400, nothing saved', async (key) => {
            await request(app.getHttpServer()).post('/task-project').send({ name: 'test1', key }).expect(400);
            expect(repository().create).not.toHaveBeenCalled();
        });

        it('POST stores the upper-cased key as fixed, whatever the body says about keyChangeable', async () => {
            await request(app.getHttpServer())
                .post('/task-project')
                .send({ name: 'Website', key: 'web', keyChangeable: true, lastTaskNumber: 40 })
                .expect(201);
            const saved = repository().create.mock.calls[0][0];
            expect(saved).toEqual(expect.objectContaining({ key: 'WEB', keyChangeable: false }));
            expect(saved.lastTaskNumber).toBeUndefined();
        });

        it('POST with a key already used in the Company → 409, nothing saved', async () => {
            takenKeys = { [mockedUserObject.companyId]: ['WEB'] };
            await request(app.getHttpServer()).post('/task-project').send({ name: 'Website', key: 'WEB' }).expect(409);
            expect(repository().create).not.toHaveBeenCalled();
        });

        it('POST with a key used only in another Company → 201', async () => {
            takenKeys = { 99: ['WEB'] };
            await request(app.getHttpServer()).post('/task-project').send({ name: 'Website', key: 'WEB' }).expect(201);
            expect(repository().isKeyTaken).toHaveBeenCalledWith(mockedUserObject.companyId, 'WEB', null);
        });

        describe('PATCH as a Company admin', () => {
            beforeEach(() => {
                callerRole = Role.Admin;
            });

            it('corrects a generated key once → 200, and the key is fixed from then on', async () => {
                await request(app.getHttpServer()).patch('/task-project/1').send({ key: 'app' }).expect(200);
                expect(repository().save).toHaveBeenCalledWith(expect.objectContaining({
                    key: 'APP',
                    keyChangeable: false,
                    // The generated key stays an alias, so its Task keys keep resolving.
                    previousKey: 'TES',
                }));
            });

            it('a second change of a key that is already fixed → 403, nothing saved', async () => {
                repository().findOne.mockResolvedValue({ ...mockedProjects, key: 'APP', keyChangeable: false });
                await request(app.getHttpServer()).patch('/task-project/1').send({ key: 'WEB' }).expect(403);
                expect(repository().save).not.toHaveBeenCalled();
            });

            it('an invalid new key → 400, nothing saved', async () => {
                await request(app.getHttpServer()).patch('/task-project/1').send({ key: 'A1' }).expect(400);
                expect(repository().save).not.toHaveBeenCalled();
            });

            it('a key already used in the Company → 409, nothing saved', async () => {
                takenKeys = { [mockedUserObject.companyId]: ['APP'] };
                await request(app.getHttpServer()).patch('/task-project/1').send({ key: 'APP' }).expect(409);
                expect(repository().isKeyTaken).toHaveBeenCalledWith(mockedUserObject.companyId, 'APP', 1);
                expect(repository().save).not.toHaveBeenCalled();
            });
        });

        it('PATCH changing the key as a project admin who is not a Company admin → 403, nothing saved', async () => {
            await request(app.getHttpServer()).patch('/task-project/1').send({ key: 'APP' }).expect(403);
            expect(repository().save).not.toHaveBeenCalled();
        });

        it('PATCH resending the stored key unchanged → 200 and the key stays changeable', async () => {
            await request(app.getHttpServer()).patch('/task-project/1').send({ name: 'test1', key: 'TES' }).expect(200);
            const saved = repository().save.mock.calls[0][0];
            expect(saved.key).toBe('TES');
            expect(saved.keyChangeable).toBe(true);
        });
    });
});
