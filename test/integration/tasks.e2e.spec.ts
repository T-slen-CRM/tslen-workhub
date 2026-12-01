import { INestApplication } from '@nestjs/common/interfaces/nest-application.interface';
import { Test } from '@nestjs/testing/test';
import request = require('supertest');
import { AuthGuard } from '../../src/resources/auth/guards/auth.guard';
import { ExecutionContext } from '@nestjs/common/interfaces/features/execution-context.interface';
import { TestingModule } from '@nestjs/testing/testing-module';
import { mockUser } from '../shared/users';
import { SlackService } from '../../src/common/services/slack/slack.service';
import { Tasks } from '../../src/resources/tasks/entities/task.entity';
import { TasksController } from '../../src/resources/tasks/tasks.controller';
import { TasksService } from '../../src/resources/tasks/tasks.service';
import { TasksRepository } from '../../src/resources/tasks/tasks.repository';
import { UploadAbstractService } from '../../src/common/services/upload/upload.abstract.service';
import { UsersService } from '../../src/resources/users/users.service';
import { UsersRepository } from '../../src/resources/users/users.repository';
import { TaskNotificationsService } from '../../src/resources/tasks/task-notifications.service';
import { TaskPhaseRepository } from '../../src/resources/task-phase/task-phase.repository';
import { ErrorService } from '../../src/common/services/error/error.service';
import { AuditLogService, ITaskHistoryEntry } from '../../src/resources/audit-log/audit-log.service';
import { TaskProjectRepository } from '../../src/resources/task-project/task-project.repository';
import { APP_GUARD } from '@nestjs/core';

describe('TasksController (e2e)', () => {
    let app: INestApplication;
    const mockedTask: Partial<Tasks> = { id: 1, title: 'test1' };
    const mockedTaskHistory: ITaskHistoryEntry[] = [{
        id: '1:title', createdAt: new Date('2026-08-17T10:00:00.000Z'), action: 'update',
        field: 'title', from: 'Old', fromLabel: null, to: 'New', toLabel: null,
        user: { id: 9, firstName: 'Jane', lastName: 'Doe' },
        agent: null,
    }];
    const mockedUserObject = mockUser;
    const caller = {
        id: mockedUserObject.id,
        role: mockedUserObject.role,
        companyId: mockedUserObject.companyId,
        email: mockedUserObject.email,
    };
    const mockedAuthGuard = { canActivate: (context: ExecutionContext) => {
        const req = context.switchToHttp().getRequest();
        req.user = mockedUserObject;
        // The global AccessGuard (not mounted here) normally sets request.caller.
        req.caller = caller;
        return true;
    } };
    let tasksRepository: { findAllForCaller: jest.Mock; saveAttachments: jest.Mock };
    let taskProjectRepository: { findAccessibleProjectIds: jest.Mock };
    beforeEach(async () => {
        tasksRepository = {
            findAllForCaller: jest.fn(() => [mockedTask]),
            saveAttachments: jest.fn((attachments) => attachments),
        };
        taskProjectRepository = { findAccessibleProjectIds: jest.fn(() => [3]) };
        const moduleFixture: TestingModule = await Test
            .createTestingModule({
                controllers: [TasksController],
                providers: [TasksService,
                    {
                        provide: TasksRepository,
                        useValue: {
                            findAll: jest.fn(() => [mockedTask]),
                            findAllForCaller: tasksRepository.findAllForCaller,
                            findOne: jest.fn(() => mockedTask),
                            deleteAttachment: jest.fn(() => undefined),
                            saveAttachments: tasksRepository.saveAttachments
                        },
                    },
                    { provide: TaskProjectRepository, useValue: taskProjectRepository },
                    {
                        provide: SlackService,
                        useValue: {
                            send: jest.fn(),
                            sendError: jest.fn(),
                            sendWarning: jest.fn(),
                            sendInfo: jest.fn(),
                        }
                    },
                    {
                        provide: UploadAbstractService,
                        useValue: {
                            uploadImage: jest.fn(() => ['url'])
                        }
                    },
                    {
                        provide: UsersService,
                        useValue: {
                            validateUserIdByRole: jest.fn(() => true)
                        }
                    },
                    {
                        provide: UsersRepository,
                        useValue: {
                            findOne: jest.fn(() => null)
                        }
                    },
                    {
                        provide: TaskNotificationsService,
                        useValue: {
                            notifyAssigned: jest.fn(),
                            notifyCommented: jest.fn(),
                            notifyPhaseMoved: jest.fn()
                        }
                    },
                    {
                        provide: TaskPhaseRepository,
                        useValue: {
                            findOne: jest.fn(() => null)
                        }
                    },
                    {
                        provide: AuditLogService,
                        useValue: {
                            findTaskHistory: jest.fn(() => mockedTaskHistory)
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

    it('/tasks (GET) lists only the caller\'s tasks across their accessible projects', async () => {
        await request(app.getHttpServer())
            .get('/tasks')
            .expect(200)
            .expect(({ body }) => {
                expect(body).toEqual([mockedTask]);
            });
        expect(taskProjectRepository.findAccessibleProjectIds).toHaveBeenCalledWith(caller);
        expect(tasksRepository.findAllForCaller).toHaveBeenCalledWith(caller, [3]);
    });
    it('/tasks/:id (GET)', async () => {
        await request(app.getHttpServer())
            .get('/tasks/1')
            .expect(200)
            .expect(({ body }) => {
                expect(body).toEqual(mockedTask);
            });
    });
    it('/tasks/:id/history (GET) - accessible to a plain authenticated user, no admin role required', async () => {
        await request(app.getHttpServer())
            .get('/tasks/1/history')
            .expect(200)
            .expect(({ body }) => {
                expect(body).toEqual(JSON.parse(JSON.stringify(mockedTaskHistory)));
            });
    });
    it('should upload attachments POST /upload-attachments', () => {
        return request(app.getHttpServer())
            .post('/tasks/upload-attachments?userId=1')
            .attach('attachments', 'test/shared/1_test.jpg')
            .field('name', 'test')
            .expect(201)
            .expect(({ body }) => {
                expect(body).toEqual([expect.objectContaining({ uploadedBy: caller.id })]);
            });
    });
    it('/tasks/delete-attachment/:id (DELETE)', async () => {
        await request(app.getHttpServer())
            .delete('/tasks/delete-attachment/2')
            .expect(200);
    });
});
