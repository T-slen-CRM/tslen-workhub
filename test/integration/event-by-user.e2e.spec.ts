import { INestApplication } from '@nestjs/common/interfaces/nest-application.interface';
import { Test } from '@nestjs/testing/test';
import request = require('supertest');
import { AuthGuard } from '../../src/resources/auth/guards/auth.guard';
import { ExecutionContext } from '@nestjs/common/interfaces/features/execution-context.interface';
import { TestingModule } from '@nestjs/testing/testing-module';
import { mockUser } from '../shared/users';
import { mockedEventByUser } from '../shared/event-by-user';
import { EventsByUserController } from '../../src/resources/events-by-user/events-by-user.controller';
import { EventsByUserService } from '../../src/resources/events-by-user/events-by-user.service';
import { EventsByUserRepository } from '../../src/resources/events-by-user/events-by-user.repository';
import { ErrorService } from '../../src/common/services/error/error.service';
import { SlackService } from '../../src/common/services/slack/slack.service';
import { GoogleService } from '../../src/common/services/google/google.service';

describe('EventByUserController (e2e)', () => {
    let app: INestApplication;
    const mockedAuthGuard = { canActivate: (context: ExecutionContext) => {
        const req = context.switchToHttp().getRequest();
        req.user = mockUser;
        return true;
    } };

    beforeEach(async () => {
        const moduleFixture: TestingModule = await Test
            .createTestingModule({
                controllers: [EventsByUserController],
                providers: [
                    {
                        provide: EventsByUserService,
                        useValue: {
                            getEventsByMonth: jest.fn(() => [mockedEventByUser]),
                            getAbsentToday: jest.fn(() => [mockedEventByUser]),
                            create: jest.fn(() => mockedEventByUser),
                            update: jest.fn(() => mockedEventByUser),
                            delete: jest.fn(() => mockedEventByUser),
                            getPending: jest.fn(() => [mockedEventByUser]),
                            approveDisapproveEvent: jest.fn(() => ({ status: 'ok' })),
                        },
                    },
                    {
                        provide: EventsByUserRepository,
                        useValue: {
                            findAll: jest.fn(() => [mockedEventByUser]),
                            findOne: jest.fn(() => mockedEventByUser),
                            create: jest.fn(() => mockedEventByUser),
                            getEventsByMonth: jest.fn(() => [mockedEventByUser]),
                            getAbsentToday: jest.fn(() => [mockedEventByUser]),
                            deleteOneWithRelations: jest.fn(() => mockedEventByUser),
                            createOneWithRelations: jest.fn(() => mockedEventByUser),
                            updateOneWithRelations: jest.fn(() => mockedEventByUser),
                            getPending: jest.fn(() => [mockedEventByUser]),
                        },
                    },
                    ErrorService,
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
                        provide: GoogleService,
                        useValue: {
                            getCalendarEvents: jest.fn(),
                            createCalendarEvent: jest.fn(),
                            updateCalendarEvent: jest.fn(),
                            deleteCalendarEvent: jest.fn(),
                        }
                    }
                ],
            })
            .overrideGuard(AuthGuard).useValue(mockedAuthGuard)
            .compile();

        // usersController = moduleFixture.get<UsersController>(UsersController);
        app = moduleFixture.createNestApplication();
        // AccessGuard isn't part of this module; set the caller it would load.
        app.use((req: { caller?: unknown }, _res: unknown, next: () => void) => {
            req.caller = { id: mockUser.id, role: mockUser.role, companyId: mockUser.companyId, email: mockUser.email };
            next();
        });
        await app.init();
    });

    afterAll(async () => {
        await app.close(); // Properly close the NestJS application
    });

    it('should be defined', () => {
        expect(app).toBeDefined();
    });
    it('events-by-user/events-by-month (GET)', async () => {
        await request(app.getHttpServer())
            .get('/events-by-user/events-by-month')
            .expect(200)
            .expect(({ body }) => {
                expect(body).toEqual([mockedEventByUser]);
            });
    });
    it('events-by-user/absent-today (GET)', async () => {
        await request(app.getHttpServer())
            .get('/events-by-user/absent-today')
            .expect(200)
            .expect(({ body }) => {
                expect(body).toEqual([mockedEventByUser]);
            });
    });
    it('events-by-user (POST)', async () => {
        await request(app.getHttpServer())
            .post('/events-by-user')
            .send(mockedEventByUser)
            .expect(201)
            .expect(({ body }) => {
                expect(body).toEqual(mockedEventByUser);
            });
    });
    it('events-by-user/:id (PATCH)', async () => {
        await request(app.getHttpServer())
            .patch('/events-by-user/1')
            .send(mockedEventByUser)
            .expect(200)
            .expect(({ body }) => {
                expect(body).toEqual(mockedEventByUser);
            });
    });
    it('events-by-user/:id (DELETE)', async () => {
        await request(app.getHttpServer())
            .delete('/events-by-user/1')
            .expect(200)
            .expect(({ body }) => {
                expect(body).toEqual(mockedEventByUser);
            });
    });
    it('events-by-user/pending (GET)', async () => {
        await request(app.getHttpServer())
            .get('/events-by-user/pending')
            .expect(200)
            .expect(({ body }) => {
                expect(body).toEqual([mockedEventByUser]);
            });
    });
    it('should call /events-by-user/approve:token (GET)', () => {
        const result = { status: 'ok' };
        return request(app.getHttpServer())
            .get('/events-by-user/approve/token')
            .expect(200)
            .expect(({ body }) => {
                expect(body).toEqual(result);
            });

    });

});
