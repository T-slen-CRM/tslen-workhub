import { INestApplication } from '@nestjs/common/interfaces/nest-application.interface';
import { Test } from '@nestjs/testing/test';
import request = require('supertest');
import { ExecutionContext } from '@nestjs/common/interfaces/features/execution-context.interface';
import { ForbiddenException } from '@nestjs/common';
import { Role } from '@tslen-workhub/shared';
import { ExternalTasksController } from '../../src/resources/external-tasks/external-tasks.controller';
import { ExternalProjectsController } from '../../src/resources/external-tasks/external-projects.controller';
import { ExternalTasksService } from '../../src/resources/external-tasks/external-tasks.service';
import { ApiTokenGuard } from '../../src/resources/api-tokens/guards/api-token.guard';
import { TasksService } from '../../src/resources/tasks/tasks.service';
import { TasksRepository } from '../../src/resources/tasks/tasks.repository';
import { TaskPhaseRepository } from '../../src/resources/task-phase/task-phase.repository';
import { TaskProjectRepository } from '../../src/resources/task-project/task-project.repository';
import { UsersRepository } from '../../src/resources/users/users.repository';
import { UsersService } from '../../src/resources/users/users.service';
import { UploadAbstractService } from '../../src/common/services/upload/upload.abstract.service';
import { TaskNotificationsService } from '../../src/resources/tasks/task-notifications.service';
import { CallerService } from '../../src/common/access/caller.service';
import { AccessEvaluator } from '../../src/common/access/access-evaluator.service';
import { ErrorService } from '../../src/common/services/error/error.service';
import { SlackService } from '../../src/common/services/slack/slack.service';

/**
 * The external API seen by an Agent's token: Task keys come back on every
 * task and are accepted wherever a task id is (issue #33). The token guard
 * is stood in for; it only resolves the token's owner.
 */
describe('External tasks API with Task keys (e2e)', () => {
    let app: INestApplication;
    const owner = { id: 7, firstName: 'Jane', lastName: 'Doe' };
    const caller = { id: 7, role: Role.Manager, companyId: 1, email: 'jane@example.com' };
    let tasksRepository: Record<string, jest.Mock>;
    let taskProjectRepository: Record<string, jest.Mock>;
    let accessEvaluator: { authorize: jest.Mock };

    beforeEach(async () => {
        tasksRepository = {
            findAllFiltered: jest.fn(async () => [
                { id: 1, title: 'A', projectId: 3, number: 42 },
                { id: 2, title: 'B', projectId: 4, number: 7 },
            ]),
            findOne: jest.fn(async (id: number) => ({ id, title: 'A', projectId: 3, number: 42 })),
            findIdByKey: jest.fn(async () => null),
        };
        taskProjectRepository = {
            findAccessibleProjectIds: jest.fn(async () => [3, 4]),
            findKeys: jest.fn(async () => new Map([[3, 'WEB'], [4, 'APP']])),
            findAllWithPhases: jest.fn(async () => [{ id: 3, name: 'Website', key: 'WEB', phases: [] }]),
        };
        accessEvaluator = { authorize: jest.fn(async () => ({ companyId: 1 })) };
        const moduleFixture = await Test.createTestingModule({
            controllers: [ExternalTasksController, ExternalProjectsController],
            providers: [
                ExternalTasksService,
                TasksService,
                ErrorService,
                { provide: SlackService, useValue: { send: jest.fn(), sendError: jest.fn(), sendWarning: jest.fn(), sendInfo: jest.fn() } },
                { provide: TasksRepository, useValue: tasksRepository },
                { provide: TaskProjectRepository, useValue: taskProjectRepository },
                { provide: TaskPhaseRepository, useValue: { findOne: jest.fn(), findProjectIds: jest.fn() } },
                { provide: UsersRepository, useValue: { findOne: jest.fn(), findOneByCondition: jest.fn() } },
                { provide: UsersService, useValue: {} },
                { provide: UploadAbstractService, useValue: {} },
                { provide: TaskNotificationsService, useValue: {} },
                { provide: CallerService, useValue: { load: jest.fn(async () => caller) } },
                { provide: AccessEvaluator, useValue: accessEvaluator },
            ],
        })
            .overrideGuard(ApiTokenGuard)
            .useValue({ canActivate: (context: ExecutionContext) => {
                context.switchToHttp().getRequest().user = owner;
                return true;
            } })
            .compile();
        app = moduleFixture.createNestApplication();
        await app.init();
    });

    afterEach(async () => {
        await app.close();
    });

    it('GET /external/tasks returns the Task key on every task', async () => {
        await request(app.getHttpServer())
            .get('/external/tasks')
            .expect(200)
            .expect(({ body }) => {
                expect(body.map((task: { key: string }) => task.key)).toEqual(['WEB-42', 'APP-7']);
            });
    });

    it('GET /external/projects returns each Project key', async () => {
        await request(app.getHttpServer())
            .get('/external/projects')
            .expect(200)
            .expect(({ body }) => expect(body[0].key).toBe('WEB'));
    });

    it('GET /external/tasks/:key finds the task by its Task key in the owner\'s Company', async () => {
        tasksRepository.findIdByKey.mockResolvedValue(1);
        await request(app.getHttpServer())
            .get('/external/tasks/web-42')
            .expect(200)
            .expect(({ body }) => expect(body).toMatchObject({ id: 1, key: 'WEB-42' }));
        expect(tasksRepository.findIdByKey).toHaveBeenCalledWith(1, 'WEB', 42);
        expect(accessEvaluator.authorize).toHaveBeenCalledWith(caller, 'task', 'read', 1);
    });

    it('GET /external/tasks/:id still accepts a numeric id and answers the key', async () => {
        await request(app.getHttpServer())
            .get('/external/tasks/1')
            .expect(200)
            .expect(({ body }) => expect(body).toMatchObject({ id: 1, key: 'WEB-42' }));
        expect(tasksRepository.findIdByKey).not.toHaveBeenCalled();
    });

    it('GET /external/tasks/:key of another Company → 404', async () => {
        await request(app.getHttpServer()).get('/external/tasks/WEB-42').expect(404);
    });

    it('GET /external/tasks/:key of a Project the owner can\'t see → 404', async () => {
        tasksRepository.findIdByKey.mockResolvedValue(1);
        accessEvaluator.authorize.mockRejectedValue(new ForbiddenException());
        await request(app.getHttpServer()).get('/external/tasks/WEB-42').expect(404);
    });

    it.each(['2147483648', 'WEB-2147483648'])('GET /external/tasks/%s beyond a Postgres integer → 404, nothing looked up', async (ref) => {
        await request(app.getHttpServer()).get(`/external/tasks/${ref}`).expect(404);
        expect(accessEvaluator.authorize).not.toHaveBeenCalled();
        expect(tasksRepository.findIdByKey).not.toHaveBeenCalled();
    });

    it('GET /external/tasks/:ref that is neither an id nor a key → 404', async () => {
        await request(app.getHttpServer()).get('/external/tasks/not-a-key').expect(404);
    });
});
