import { TestBed } from '@automock/jest';
import { ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Role } from '@tslen-workhub/shared';
import { CallerService } from '../../../../src/common/access/caller.service';
import { AccessEvaluator } from '../../../../src/common/access/access-evaluator.service';
import { Caller } from '../../../../src/common/access/access.types';
import { ExternalTasksService } from '../../../../src/resources/external-tasks/external-tasks.service';
import { TasksService } from '../../../../src/resources/tasks/tasks.service';
import { TasksRepository } from '../../../../src/resources/tasks/tasks.repository';
import { TaskPhaseRepository } from '../../../../src/resources/task-phase/task-phase.repository';
import { TaskProjectRepository } from '../../../../src/resources/task-project/task-project.repository';
import { UsersRepository } from '../../../../src/resources/users/users.repository';
import { Tasks } from '../../../../src/resources/tasks/entities/task.entity';
import { TaskPhase } from '../../../../src/resources/task-phase/entities/task-phase.entity';
import { Users } from '../../../../src/resources/users/entities/users.entity';

describe('ExternalTasksService', () => {
    let service: ExternalTasksService;
    let tasksService: jest.Mocked<TasksService>;
    let tasksRepository: jest.Mocked<TasksRepository>;
    let taskPhaseRepository: jest.Mocked<TaskPhaseRepository>;
    let taskProjectRepository: jest.Mocked<TaskProjectRepository>;
    let usersRepository: jest.Mocked<UsersRepository>;
    let callerService: jest.Mocked<CallerService>;
    let accessEvaluator: jest.Mocked<AccessEvaluator>;

    const caller: Caller = { id: 7, role: Role.Manager, companyId: 1, email: 'jane@example.com' };
    const user = { id: 7, firstName: 'Jane', lastName: 'Doe' } as Users;

    beforeEach(() => {
        const { unit, unitRef } = TestBed.create(ExternalTasksService).compile();
        service = unit;
        tasksService = unitRef.get(TasksService);
        tasksRepository = unitRef.get(TasksRepository);
        taskPhaseRepository = unitRef.get(TaskPhaseRepository);
        taskProjectRepository = unitRef.get(TaskProjectRepository);
        usersRepository = unitRef.get(UsersRepository);
        callerService = unitRef.get(CallerService);
        accessEvaluator = unitRef.get(AccessEvaluator);
        callerService.load.mockResolvedValue(caller);
        accessEvaluator.authorize.mockResolvedValue({ companyId: 1 });
        taskProjectRepository.findAccessInfo.mockResolvedValue({ companyId: 1 } as never);
    });

    describe('list', () => {
        it('passes the accessible project ids to TasksRepository.findAllFiltered', async () => {
            const tasks = [{ id: 1 }] as Tasks[];
            taskProjectRepository.findAccessibleProjectIds.mockResolvedValue([3, 4]);
            tasksRepository.findAllFiltered.mockResolvedValue(tasks);

            const result = await service.list({ projectId: 3 }, user);

            expect(callerService.load).toHaveBeenCalledWith(7);
            expect(tasksRepository.findAllFiltered).toHaveBeenCalledWith({ projectId: 3 }, [3, 4]);
            expect(result).toEqual([{ id: 1, key: null }]);
        });

        it('returns [] without querying when the caller has no accessible projects', async () => {
            taskProjectRepository.findAccessibleProjectIds.mockResolvedValue([]);

            await expect(service.list({}, user)).resolves.toEqual([]);
            expect(tasksRepository.findAllFiltered).not.toHaveBeenCalled();
        });

        it('returns [] without querying when filters.projectId is not accessible', async () => {
            taskProjectRepository.findAccessibleProjectIds.mockResolvedValue([3, 4]);

            await expect(service.list({ projectId: 99 }, user)).resolves.toEqual([]);
            expect(tasksRepository.findAllFiltered).not.toHaveBeenCalled();
        });

        it('throws Unauthorized when the token owner cannot be loaded', async () => {
            callerService.load.mockResolvedValue(null);

            await expect(service.list({}, user)).rejects.toThrow(UnauthorizedException);
        });
    });

    describe('listProjects', () => {
        it('passes the accessible project ids to findAllWithPhases', async () => {
            const projects = [{ id: 7, name: 'Marketing', key: 'MAR', phases: [{ id: 14, name: 'ToDo' }] }];
            taskProjectRepository.findAccessibleProjectIds.mockResolvedValue([7]);
            taskProjectRepository.findAllWithPhases.mockResolvedValue(projects);

            const result = await service.listProjects(user);

            expect(taskProjectRepository.findAllWithPhases).toHaveBeenCalledWith([7]);
            expect(result).toBe(projects);
        });

        it('returns [] without querying when nothing is accessible', async () => {
            taskProjectRepository.findAccessibleProjectIds.mockResolvedValue([]);

            await expect(service.listProjects(user)).resolves.toEqual([]);
            expect(taskProjectRepository.findAllWithPhases).not.toHaveBeenCalled();
        });

        it('throws Unauthorized when the token owner cannot be loaded', async () => {
            callerService.load.mockResolvedValue(null);

            await expect(service.listProjects(user)).rejects.toThrow(UnauthorizedException);
        });
    });

    describe('create', () => {
        beforeEach(() => {
            taskPhaseRepository.findOne.mockResolvedValue({ id: 5 } as TaskPhase);
            taskPhaseRepository.findProjectIds.mockResolvedValue([9]);
            tasksService.create.mockResolvedValue({ id: 1 } as Tasks);
        });

        it('derives projectId from the phase, authorizes create on it and ignores any client-supplied projectId', async () => {
            const created = { id: 1 } as Tasks;
            tasksService.create.mockResolvedValue(created);

            const result = await service.create({ title: 'New task', phaseId: 5, projectId: 1234 } as never, user);

            expect(accessEvaluator.authorize).toHaveBeenCalledWith(caller, 'task', 'create', { projectId: 9 });
            expect(tasksService.create).toHaveBeenCalledWith(expect.objectContaining({
                title: 'New task',
                phaseId: 5,
                projectId: 9,
                priority: '',
            }), caller);
            expect(tasksService.create.mock.calls[0][0]).not.toHaveProperty('taskProjectPermissions');
            expect(result).toBe(created);
        });

        it('answers the created task with its Task key', async () => {
            tasksService.create.mockResolvedValue({ id: 1, projectId: 9, number: 12 } as Tasks);
            taskProjectRepository.findKeys.mockResolvedValue(new Map([[9, 'WEB']]));

            const result = await service.create({ title: 'New task', phaseId: 5 } as never, user);

            expect(taskProjectRepository.findKeys).toHaveBeenCalledWith([9]);
            expect(result.key).toBe('WEB-12');
        });

        it('passes through an explicit priority instead of defaulting it', async () => {
            await service.create({ title: 'New task', phaseId: 5, priority: 'high' } as never, user);

            expect(tasksService.create).toHaveBeenCalledWith(expect.objectContaining({ priority: 'high' }), caller);
        });

        it('throws NotFoundException for an unknown phaseId', async () => {
            taskPhaseRepository.findOne.mockResolvedValue(null);

            await expect(service.create({ title: 'New task', phaseId: 999 } as never, user))
                .rejects.toThrow(NotFoundException);
            expect(tasksService.create).not.toHaveBeenCalled();
        });

        it('throws NotFoundException for a phase with no associated project', async () => {
            taskPhaseRepository.findProjectIds.mockResolvedValue([]);

            await expect(service.create({ title: 'New task', phaseId: 5 } as never, user))
                .rejects.toThrow(NotFoundException);
            expect(tasksService.create).not.toHaveBeenCalled();
        });

        it('throws Unauthorized when the token owner cannot be loaded', async () => {
            callerService.load.mockResolvedValue(null);

            await expect(service.create({ title: 'New task', phaseId: 5 } as never, user))
                .rejects.toThrow(UnauthorizedException);
            expect(tasksService.create).not.toHaveBeenCalled();
        });

        it('rethrows Forbidden when the project is accessible but not writable', async () => {
            accessEvaluator.authorize.mockRejectedValue(new ForbiddenException());

            await expect(service.create({ title: 'New task', phaseId: 5 } as never, user))
                .rejects.toThrow(ForbiddenException);
            expect(tasksService.create).not.toHaveBeenCalled();
        });

        it('throws NotFound when the project is not accessible at all', async () => {
            accessEvaluator.authorize.mockRejectedValue(new NotFoundException());

            await expect(service.create({ title: 'New task', phaseId: 5 } as never, user))
                .rejects.toThrow(NotFoundException);
            expect(tasksService.create).not.toHaveBeenCalled();
        });

        it('for a multi-project phase picks the lowest writable project id', async () => {
            taskPhaseRepository.findProjectIds.mockResolvedValue([12, 9, 4]);
            accessEvaluator.authorize.mockImplementation(async (_c, _r, _a, target) => {
                if ((target as { projectId: number }).projectId === 4) {
                    throw new ForbiddenException();
                }
                return { companyId: 1 };
            });

            await service.create({ title: 'New task', phaseId: 5 } as never, user);

            expect(tasksService.create).toHaveBeenCalledWith(expect.objectContaining({ projectId: 9, phaseId: 5 }), caller);
        });

        it('for a multi-project phase answers Forbidden when one is accessible-only and the rest hidden', async () => {
            taskPhaseRepository.findProjectIds.mockResolvedValue([4, 9]);
            accessEvaluator.authorize.mockImplementation(async (_c, _r, _a, target) => {
                throw (target as { projectId: number }).projectId === 4 ? new NotFoundException() : new ForbiddenException();
            });

            await expect(service.create({ title: 'New task', phaseId: 5 } as never, user))
                .rejects.toThrow(ForbiddenException);
        });

        it('creates the task as the token owner (TasksService forces author and createdAt from the caller)', async () => {
            await service.create({ title: 'New task', phaseId: 5 } as never, user);

            expect(tasksService.create.mock.calls[0][1]).toBe(caller);
            expect(tasksService.create.mock.calls[0][0]).not.toHaveProperty('createdBy');
        });

        it('resolves assigneeEmail to an active user of the project company', async () => {
            usersRepository.findOneByCondition.mockResolvedValue({ id: 42, isActive: 1, lastDayInCompany: null } as Users);

            await service.create({ title: 'New task', phaseId: 5, assigneeEmail: 'assignee@example.com' } as never, user);

            expect(taskProjectRepository.findAccessInfo).toHaveBeenCalledWith(9, 7);
            expect(usersRepository.findOneByCondition).toHaveBeenCalledWith({
                where: { email: 'assignee@example.com', companyId: 1 },
            });
            expect(tasksService.create).toHaveBeenCalledWith(expect.objectContaining({
                taskUserAssignmentRelations: [{ userId: 42 }],
            }), caller);
        });

        it('does not look up a user when no assigneeEmail is given', async () => {
            await service.create({ title: 'New task', phaseId: 5 } as never, user);

            expect(usersRepository.findOneByCondition).not.toHaveBeenCalled();
            expect(tasksService.create).toHaveBeenCalledWith(expect.objectContaining({ taskUserAssignmentRelations: undefined }), caller);
        });

        it('throws NotFoundException for an assignee outside the project company (query returns none)', async () => {
            usersRepository.findOneByCondition.mockResolvedValue(null);

            await expect(service.create({ title: 'New task', phaseId: 5, assigneeEmail: 'other@example.com' } as never, user))
                .rejects.toThrow('User with email other@example.com not found');
            expect(tasksService.create).not.toHaveBeenCalled();
        });

        it('throws NotFoundException for an inactive assignee', async () => {
            usersRepository.findOneByCondition.mockResolvedValue({ id: 42, isActive: 0, lastDayInCompany: null } as Users);

            await expect(service.create({ title: 'New task', phaseId: 5, assigneeEmail: 'gone@example.com' } as never, user))
                .rejects.toThrow(NotFoundException);
            expect(tasksService.create).not.toHaveBeenCalled();
        });

        it('throws NotFoundException when the project has a null company', async () => {
            taskProjectRepository.findAccessInfo.mockResolvedValue({ companyId: null } as never);

            await expect(service.create({ title: 'New task', phaseId: 5, assigneeEmail: 'a@example.com' } as never, user))
                .rejects.toThrow(NotFoundException);
            expect(usersRepository.findOneByCondition).not.toHaveBeenCalled();
        });
    });
});
