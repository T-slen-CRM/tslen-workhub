import { TestBed } from '@automock/jest';
import { TasksService } from '../../../../src/resources/tasks/tasks.service';
import { TasksRepository } from '../../../../src/resources/tasks/tasks.repository';
import { TaskNotificationsService } from '../../../../src/resources/tasks/task-notifications.service';
import { TaskPhaseRepository } from '../../../../src/resources/task-phase/task-phase.repository';
import { UsersService } from '../../../../src/resources/users/users.service';
import { UsersRepository } from '../../../../src/resources/users/users.repository';
import { mockedTask } from '../../../shared/task';
import { Tasks } from '../../../../src/resources/tasks/entities/task.entity';
import { Users } from '../../../../src/resources/users/entities/users.entity';
import { TaskPhase } from '../../../../src/resources/task-phase/entities/task-phase.entity';
import { UpdateTaskDto } from '../../../../src/resources/tasks/dto/update-task.dto';
import { UploadAbstractService } from '../../../../src/common/services/upload/upload.abstract.service';
import { TaskAttachments } from '../../../../src/resources/tasks/entities/task-attachments.entity';
import { TaskProjectRepository } from '../../../../src/resources/task-project/task-project.repository';
import { Caller } from '../../../../src/common/access/access.types';
import { Role } from '@tslen-workhub/shared';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';

describe('TasksService', () => {
    let service: TasksService;
    let repository: jest.Mocked<TasksRepository>;
    let taskNotificationsService: jest.Mocked<TaskNotificationsService>;
    let taskPhaseRepository: jest.Mocked<TaskPhaseRepository>;
    let usersService: jest.Mocked<UsersService>;
    let usersRepository: jest.Mocked<UsersRepository>;
    let uploadService: jest.Mocked<UploadAbstractService>;
    let taskProjectRepository: jest.Mocked<TaskProjectRepository>;
    const caller: Caller = { id: 1, role: Role.User, companyId: 1, email: 'u@example.com' };

    const actor = { id: 1, firstName: 'Ann', lastName: 'Actor' } as Users;
    const existingAssignee = { id: 2 } as Users;
    const newAssignee = { id: 3 } as Users;
    const author = { id: 4, firstName: 'Zoe', lastName: 'Author' } as Users;

    beforeEach(() => {
        const { unit, unitRef } = TestBed.create(TasksService).compile();
        service = unit;
        repository = unitRef.get(TasksRepository);
        taskNotificationsService = unitRef.get(TaskNotificationsService);
        taskPhaseRepository = unitRef.get(TaskPhaseRepository);
        usersService = unitRef.get(UsersService);
        usersRepository = unitRef.get(UsersRepository);
        uploadService = unitRef.get(UploadAbstractService as never);
        taskProjectRepository = unitRef.get(TaskProjectRepository);
        usersRepository.findOne.mockResolvedValue(actor);
        taskProjectRepository.findAccessInfo.mockResolvedValue({ companyId: 1, isMember: true, level: 'write' });
        taskPhaseRepository.findProjectIds.mockResolvedValue([1]);
        repository.loadWriteFacts.mockResolvedValue({
            activeUserCompanyIds: new Map([[2, 1], [3, 1]]),
            claimableAttachmentIds: new Set<number>(),
        });
    });

    it('should be defined', () => {
        expect(service).toBeDefined();
    });

    describe('create', () => {
        it('persists only the sanitized payload with the caller as author', async () => {
            const created = { id: 5 } as Tasks;
            repository.createOneWithRelations.mockResolvedValue(created);
            repository.loadWriteFacts.mockResolvedValue({
                activeUserCompanyIds: new Map([[2, 1]]),
                claimableAttachmentIds: new Set([50]),
            });

            const result = await service.create({
                id: 77,
                title: 'New',
                priority: 'low',
                projectId: 1,
                phaseId: 1,
                createdBy: 'someone@example.com',
                createdByName: 'Someone Else',
                project: { id: 9 },
                url: '/tasks',
                taskUserAssignmentRelations: [{ userId: 2, user: { id: 9 } }],
                taskAttachments: [{ id: 50, url: 'x', taskId: 3 }],
            } as never, caller);

            expect(result).toBe(created);
            expect(repository.loadWriteFacts).toHaveBeenCalledWith(caller.id, [2], [50]);
            expect(taskProjectRepository.findAccessInfo).toHaveBeenCalledWith(1, caller.id);
            expect(taskPhaseRepository.findProjectIds).toHaveBeenCalledWith(1);
            expect(repository.createOneWithRelations).toHaveBeenCalledWith({
                title: 'New',
                priority: 'low',
                projectId: 1,
                phaseId: 1,
                createdBy: '1',
                createdByName: 'Ann Actor',
                createdAt: expect.any(Date),
                taskUserAssignmentRelations: [{ userId: 2 }],
                taskAttachments: [{ id: 50 }],
            }, null);
        });

        it('saves nothing when the sanitizer rejects the body', async () => {
            await expect(service.create({ title: 'x', priority: 'low', projectId: 1, taskAttachments: [{ id: 51 }] } as never, caller))
                .rejects.toThrow(ForbiddenException);
            expect(repository.createOneWithRelations).not.toHaveBeenCalled();
        });
    });

    describe('multiReordering', () => {
        const taskA = { id: 1, projectId: 1, phaseId: 1, taskAttachments: [], taskUserAssignmentRelations: [] } as unknown as Tasks;
        const taskB = { id: 2, projectId: 1, phaseId: 1, taskAttachments: [], taskUserAssignmentRelations: [] } as unknown as Tasks;

        it('persists only {id, orderId, phaseId} per item', async () => {
            repository.findOne.mockImplementation((id: number) => Promise.resolve(id === 1 ? taskA : taskB));
            const saved = [taskA, taskB];
            repository.multiReordering.mockResolvedValue(saved);

            const result = await service.multiReordering([
                { ...taskA, orderId: 0, phaseId: 1, title: 'hijack', projectId: 99, taskAttachments: [{ id: 9 }] },
                { ...taskB, orderId: 1, phaseId: 1 },
            ] as never, caller);

            expect(result).toBe(saved);
            expect(repository.multiReordering).toHaveBeenCalledWith([
                { id: 1, orderId: 0, phaseId: 1 },
                { id: 2, orderId: 1, phaseId: 1 },
            ]);
        });

        it('fails the whole batch when one item moves to a phase outside its project', async () => {
            repository.findOne.mockImplementation((id: number) => Promise.resolve(id === 1 ? taskA : taskB));
            taskPhaseRepository.findProjectIds.mockImplementation((phaseId: number) => Promise.resolve(phaseId === 2 ? [1] : [8]));

            await expect(service.multiReordering([
                { id: 1, orderId: 0, phaseId: 2 },
                { id: 2, orderId: 1, phaseId: 3 },
            ] as never, caller)).rejects.toThrow(ForbiddenException);
            expect(repository.multiReordering).not.toHaveBeenCalled();
        });

        it('answers 404 for an unknown task id and saves nothing', async () => {
            repository.findOne.mockResolvedValue(null);

            await expect(service.multiReordering([{ id: 404, orderId: 0 }] as never, caller)).rejects.toThrow(NotFoundException);
            expect(repository.multiReordering).not.toHaveBeenCalled();
        });

        it('rejects a non-array payload', async () => {
            await expect(service.multiReordering({} as never, caller)).rejects.toThrow(BadRequestException);
        });
    });

    describe('update', () => {
        it('persists only the sanitized payload and uses the caller as the actor', async () => {
            const before = {
                id: 1, phaseId: 1, projectId: 1, createdBy: '4',
                taskUserAssignmentRelations: [{ id: 30, userId: 2, user: existingAssignee }],
                taskAttachments: [{ id: 40 }],
            } as unknown as Tasks;
            repository.findOne.mockImplementation(() => Promise.resolve({ ...before } as Tasks));
            repository.updateOneWithRelations.mockImplementation(async (entity) => entity as unknown as Tasks);

            await service.update(1, {
                id: 1, title: 'Renamed', actorUserId: 99, createdBy: '99', createdByName: 'Forged',
                project: { id: 9 }, comments: [{ id: 1 }],
                taskUserAssignmentRelations: [{ id: 30, userId: 2, taskId: 555, user: { id: 9 } }, { userId: 3 }],
                taskAttachments: [{ id: 40, url: 'x' }],
            } as never, caller);

            const saved = repository.updateOneWithRelations.mock.calls[0][0] as unknown as Record<string, unknown>;
            expect(saved).toMatchObject({
                id: 1, title: 'Renamed', createdBy: '4', updatedAt: expect.any(Date),
                taskUserAssignmentRelations: [{ id: 30, userId: 2, taskId: 1 }, { userId: 3, taskId: 1 }],
                taskAttachments: [{ id: 40 }],
            });
            expect(saved).not.toHaveProperty('project');
            expect(saved).not.toHaveProperty('comments');
            expect(saved).not.toHaveProperty('actorUserId');
            expect(saved.createdByName).toBeUndefined();
            expect(usersRepository.findOne).toHaveBeenCalledWith(caller.id);
            expect(usersRepository.findOne).not.toHaveBeenCalledWith(99);
        });

        it('lets an edit keep an existing assignee who is no longer active (R22)', async () => {
            const before = {
                id: 1, phaseId: 1, projectId: 1,
                taskUserAssignmentRelations: [{ id: 30, userId: 5, user: { id: 5 } }],
                taskAttachments: [],
            } as unknown as Tasks;
            repository.findOne.mockImplementation(() => Promise.resolve({ ...before } as Tasks));
            repository.updateOneWithRelations.mockImplementation(async (entity) => entity as unknown as Tasks);

            await service.update(1, {
                title: 'Renamed', taskUserAssignmentRelations: [{ id: 30, userId: 5, taskId: 1 }],
            } as never, caller);

            expect(repository.updateOneWithRelations).toHaveBeenCalledWith(expect.objectContaining({
                title: 'Renamed', taskUserAssignmentRelations: [{ id: 30, userId: 5, taskId: 1 }],
            }));
        });

        it('answers 404 for an unknown task and saves nothing', async () => {
            repository.findOne.mockResolvedValue(null);

            await expect(service.update(404, { title: 'x' } as never, caller)).rejects.toThrow(NotFoundException);
            expect(repository.updateOneWithRelations).not.toHaveBeenCalled();
        });

        it('saves nothing when an assignment row belongs to another task', async () => {
            repository.findOne.mockResolvedValue({
                id: 1, phaseId: 1, projectId: 1, taskUserAssignmentRelations: [], taskAttachments: [],
            } as unknown as Tasks);

            await expect(service.update(1, { taskUserAssignmentRelations: [{ id: 31, userId: 2 }] } as never, caller))
                .rejects.toThrow(ForbiddenException);
            expect(repository.updateOneWithRelations).not.toHaveBeenCalled();
        });

        it('notifies only the newly added assignees, excluding the actor', async () => {
            const before = {
                id: 1, phaseId: 1, projectId: 1,
                taskUserAssignmentRelations: [{ userId: 2, user: existingAssignee }],
            } as unknown as Tasks;
            const after = {
                id: 1, phaseId: 1, projectId: 1, title: 'Ship it',
                taskUserAssignmentRelations: [
                    { userId: 2, user: existingAssignee },
                    { userId: 3, user: newAssignee },
                ],
            } as unknown as Tasks;
            repository.findOne.mockResolvedValue(before);
            repository.updateOneWithRelations.mockResolvedValue(after);

            await service.update(1, { actorUserId: 1, phaseId: 1 } as UpdateTaskDto, caller);

            expect(taskNotificationsService.notifyAssigned).toHaveBeenCalledWith(after, [newAssignee], actor);
        });

        it('does not fire an assignment notification when the assignee list is unchanged', async () => {
            const before = {
                id: 1, phaseId: 1, projectId: 1,
                taskUserAssignmentRelations: [{ userId: 2, user: existingAssignee }],
            } as unknown as Tasks;
            const after = { ...before, title: 'Renamed' } as Tasks;
            repository.findOne.mockResolvedValue(before);
            repository.updateOneWithRelations.mockResolvedValue(after);

            await service.update(1, { actorUserId: 1 } as UpdateTaskDto, caller);

            expect(taskNotificationsService.notifyAssigned).not.toHaveBeenCalled();
        });

        it('notifies assignees and author on a phase move (actor-exclusion happens downstream in TaskNotificationsService)', async () => {
            const before = {
                id: 1, phaseId: 1, projectId: 1, createdBy: '4',
                taskUserAssignmentRelations: [{ userId: 2, user: existingAssignee }],
            } as unknown as Tasks;
            const after = { ...before, phaseId: 2 } as Tasks;
            repository.findOne.mockResolvedValue(before);
            repository.updateOneWithRelations.mockResolvedValue(after);
            usersRepository.findOne.mockImplementation((id: number) => Promise.resolve(id === 1 ? actor : author));
            taskPhaseRepository.findOne
                .mockResolvedValueOnce({ id: 1, name: 'To Do' } as TaskPhase)
                .mockResolvedValueOnce({ id: 2, name: 'In Progress' } as TaskPhase);

            await service.update(1, { actorUserId: 1, phaseId: 2 } as UpdateTaskDto, caller);

            expect(taskNotificationsService.notifyPhaseMoved).toHaveBeenCalledWith(
                after, 'To Do', 'In Progress', [existingAssignee, author], actor,
            );
        });

        it('does not fire a phase-move notification when phaseId is unchanged', async () => {
            const before = {
                id: 1, phaseId: 1, projectId: 1,
                taskUserAssignmentRelations: [],
            } as unknown as Tasks;
            const after = { ...before, title: 'Renamed' } as Tasks;
            repository.findOne.mockResolvedValue(before);
            repository.updateOneWithRelations.mockResolvedValue(after);

            await service.update(1, { actorUserId: 1, phaseId: 1 } as UpdateTaskDto, caller);

            expect(taskNotificationsService.notifyPhaseMoved).not.toHaveBeenCalled();
        });

        it('never resolves the actor via the RBAC-scoped UsersService.findOneById (regression: it dereferences user.companyId and crashes when passed null)', async () => {
            const before = {
                id: 1, phaseId: 1, projectId: 1,
                taskUserAssignmentRelations: [{ userId: 2, user: existingAssignee }],
            } as unknown as Tasks;
            const after = {
                id: 1, phaseId: 1, projectId: 1,
                taskUserAssignmentRelations: [
                    { userId: 2, user: existingAssignee },
                    { userId: 3, user: newAssignee },
                ],
            } as unknown as Tasks;
            repository.findOne.mockResolvedValue(before);
            repository.updateOneWithRelations.mockResolvedValue(after);

            await service.update(1, { actorUserId: 1, phaseId: 1 } as UpdateTaskDto, caller);

            expect(usersService.findOneById).not.toHaveBeenCalled();
            expect(usersRepository.findOne).toHaveBeenCalledWith(1);
        });
    });

    describe('deleteAttachment', () => {
        it('forwards to the repository', async () => {
            repository.deleteAttachment.mockResolvedValue(undefined);

            await service.deleteAttachment(2);

            expect(repository.deleteAttachment).toHaveBeenCalledWith(2);
        });
    });

    describe('uploadFiles', () => {
        // Regression: uploadFiles used to build TaskAttachments objects in
        // memory without saving them, so the frontend's immediate-upload
        // chip list got attachments with no id - deleting one before the
        // task was saved (DELETE /tasks/delete-attachment/:id) shipped
        // "undefined" as the id. Persisting here means every returned row
        // already has a real id, taskId null until the task itself is saved.
        it('persists each uploaded file as a TaskAttachments row and returns the saved (real-id) rows', async () => {
            usersService.validateUserIdByRole.mockReturnValue(undefined);
            uploadService.uploadImage.mockResolvedValue(['/uploads/a.png']);
            const saved = [{ id: 5, url: '/uploads/a.png', originName: 'a.png' }] as TaskAttachments[];
            repository.saveAttachments.mockResolvedValue(saved);
            const file = { filename: 'a', mimetype: 'image/png', originalname: 'a.png' } as Express.Multer.File;

            const result = await service.uploadFiles(caller, 1, [file]);

            expect(repository.saveAttachments).toHaveBeenCalledWith([
                expect.objectContaining({ url: '/uploads/a.png', originName: 'a.png', name: 'a', type: 'image/png' }),
            ]);
            expect(result).toBe(saved);
        });

        it('records the caller as the uploader of every saved row', async () => {
            usersService.validateUserIdByRole.mockReturnValue(undefined);
            uploadService.uploadImage.mockResolvedValue(['/uploads/a.png']);
            repository.saveAttachments.mockImplementation(async (rows) => rows);
            const file = { filename: 'a', mimetype: 'image/png', originalname: 'a.png' } as Express.Multer.File;

            await service.uploadFiles(caller, 1, [file, file]);

            const rows = repository.saveAttachments.mock.calls[0][0];
            expect(rows).toHaveLength(2);
            expect(rows.every((row) => row.uploadedBy === caller.id && row.taskId === undefined)).toBe(true);
            expect(usersService.validateUserIdByRole).toHaveBeenCalledWith(1, caller);
        });
    });

    describe('findAllForCaller', () => {
        it('lists the caller\'s tasks across the projects they can access', async () => {
            const tasks = [mockedTask] as unknown as Tasks[];
            taskProjectRepository.findAccessibleProjectIds.mockResolvedValue([3, 4]);
            repository.findAllForCaller.mockResolvedValue(tasks);

            const result = await service.findAllForCaller(caller);

            expect(taskProjectRepository.findAccessibleProjectIds).toHaveBeenCalledWith(caller);
            expect(repository.findAllForCaller).toHaveBeenCalledWith(caller, [3, 4]);
            expect(result).toBe(tasks);
        });
    });
});
