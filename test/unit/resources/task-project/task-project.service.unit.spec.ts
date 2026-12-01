import { TaskProjectService } from '../../../../src/resources/task-project/task-project.service';
import { TestBed } from '@automock/jest';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Role } from '@tslen-workhub/shared';
import { Caller } from '../../../../src/common/access/access.types';
import { TaskProjectRepository } from '../../../../src/resources/task-project/task-project.repository';
import { TaskProject } from '../../../../src/resources/task-project/entities/task-project.entity';
import { CreateTaskProjectDto } from '../../../../src/resources/task-project/dto/create-task-project.dto';
import { UpdateTaskProjectDto } from '../../../../src/resources/task-project/dto/update-task-project.dto';
import { TaskProjectWriteContext } from '../../../../src/resources/task-project/task-project-write.sanitizer';
import { TasksGateway } from '../../../../src/resources/tasks/gateway/tasks.gateway';

const caller: Caller = { id: 7, role: Role.Manager, companyId: 4, email: 'm@example.com' };

function context (overrides: Partial<TaskProjectWriteContext> = {}): TaskProjectWriteContext {
    return {
        projectId: null,
        companyUserIds: new Set([7, 8]),
        ownPermissionIds: new Set(),
        ownRelationPhaseIds: new Map(),
        linkedPhaseIds: new Set(),
        ...overrides,
    };
}

describe('TaskProjectService', () => {
    let service: TaskProjectService;
    let repository: jest.Mocked<TaskProjectRepository>;
    let gateway: jest.Mocked<TasksGateway>;

    beforeEach(async () => {
        const { unit, unitRef } = TestBed.create(TaskProjectService).compile();
        service = unit;
        repository = unitRef.get(TaskProjectRepository);
        gateway = unitRef.get(TasksGateway);
        repository.create.mockImplementation(async (data) => data as TaskProject);
        repository.save.mockImplementation(async (data) => data as TaskProject);
    });

    it('should be defined', () => {
        expect(service).toBeDefined();
    });

    describe('create', () => {
        beforeEach(() => {
            repository.loadWriteContext.mockResolvedValue(context());
        });

        const saved = () => repository.create.mock.calls[0][0] as Partial<TaskProject>;

        it('loads the write context for the caller\'s company and the referenced users', async () => {
            await service.create({ name: 'p', key: 'PRJ', taskProjectPermissions: [{ userId: 8 }] } as unknown as CreateTaskProjectDto, caller);
            expect(repository.loadWriteContext).toHaveBeenCalledWith(null, 4, [8]);
        });

        it("forces the caller's company and drops body companyId/id/tasks", async () => {
            await service.create({ name: 'p', key: 'PRJ', companyId: 99, id: 5, tasks: [{ id: 500 }] } as unknown as CreateTaskProjectDto, caller);
            expect(saved()).toEqual({
                name: 'p', key: 'PRJ', keyChangeable: false,
                companyId: 4,
                taskProjectPermissions: [{ userId: 7, permission: 'admin' }],
            });
        });

        it('adds the caller as project admin when missing', async () => {
            await service.create({
                name: 'p', key: 'PRJ',
                taskProjectPermissions: [{ userId: 8, permission: 'read' }],
            } as unknown as CreateTaskProjectDto, caller);
            expect(saved().taskProjectPermissions).toEqual([
                { userId: 8, permission: 'read' },
                { userId: 7, permission: 'admin' },
            ]);
        });

        it('raises an existing lower caller entry to admin without duplicating it', async () => {
            await service.create({
                name: 'p', key: 'PRJ',
                taskProjectPermissions: [{ userId: 7, permission: 'read' }, { userId: 8, permission: null }],
            } as unknown as CreateTaskProjectDto, caller);
            expect(saved().taskProjectPermissions).toEqual([
                { userId: 7, permission: 'admin' },
                { userId: 8, permission: null },
            ]);
        });

        it('strips ids and nested objects from every nested entry', async () => {
            await service.create({
                name: 'p', key: 'PRJ',
                taskProjectPermissions: [{ id: 50, projectId: 2, userId: 8, permission: 'write', project: { id: 2 } }],
                phases: [{ id: 70, name: 'ToDo', tasks: [{ id: 500 }] }],
            } as unknown as CreateTaskProjectDto, caller);
            expect(saved().taskProjectPermissions).toEqual([{ userId: 8, permission: 'write' }, { userId: 7, permission: 'admin' }]);
            expect(saved().phases).toEqual([{ name: 'ToDo' }]);
        });

        it('403 and nothing saved for a permission user of another company', async () => {
            await expect(service.create({
                name: 'p', key: 'PRJ', taskProjectPermissions: [{ userId: 99 }],
            } as unknown as CreateTaskProjectDto, caller)).rejects.toBeInstanceOf(ForbiddenException);
            expect(repository.create).not.toHaveBeenCalled();
        });

        it('403 and nothing saved for a relation referencing an existing phase', async () => {
            await expect(service.create({
                name: 'p', key: 'PRJ', projectPhasesRelations: [{ phaseId: 30 }],
            } as unknown as CreateTaskProjectDto, caller)).rejects.toBeInstanceOf(ForbiddenException);
            expect(repository.create).not.toHaveBeenCalled();
        });
    });

    describe('update', () => {
        beforeEach(() => {
            repository.findOne.mockResolvedValue({ id: 1, companyId: 4, name: 'old' } as TaskProject);
            repository.loadWriteContext.mockResolvedValue(context({
                projectId: 1,
                ownPermissionIds: new Set([10]),
                ownRelationPhaseIds: new Map([[20, 30]]),
                linkedPhaseIds: new Set([30]),
                storedPermissions: new Map([[10, { userId: 7, permission: 'admin' }]]),
            }));
        });

        it("loads the write context for the project's stored company", async () => {
            await service.update(1, { taskProjectPermissions: [{ id: 10, userId: 8 }] } as unknown as UpdateTaskProjectDto, 'admin');
            expect(repository.loadWriteContext).toHaveBeenCalledWith(1, 4, [8]);
        });

        it("keeps the stored companyId and id (owner's company wins)", async () => {
            await service.update(1, { name: 'new', companyId: 99, id: 2 } as unknown as UpdateTaskProjectDto, 'admin');
            expect(repository.save).toHaveBeenCalledWith({ id: 1, companyId: 4, name: 'new' });
        });

        it('drops top-level tasks and nested phase tasks', async () => {
            await service.update(1, {
                tasks: [{ id: 500 }],
                phases: [{ id: 30, name: 'ToDo', tasks: [{ id: 501 }] }, { name: 'New', tasks: [{ id: 502 }] }],
            } as unknown as UpdateTaskProjectDto, 'admin');
            expect(repository.save).toHaveBeenCalledWith({
                id: 1, companyId: 4, name: 'old',
                phases: [{ id: 30, name: 'ToDo' }, { name: 'New' }],
            });
        });

        it("403 and nothing saved when a permission row id belongs to another project", async () => {
            await expect(service.update(1, {
                taskProjectPermissions: [{ id: 99, userId: 7, permission: 'admin' }],
            } as unknown as UpdateTaskProjectDto, 'admin')).rejects.toBeInstanceOf(ForbiddenException);
            expect(repository.save).not.toHaveBeenCalled();
        });

        it('403 and nothing saved when a phase is not linked to the project', async () => {
            await expect(service.update(1, {
                phases: [{ id: 31, name: 'Foreign' }],
            } as unknown as UpdateTaskProjectDto, 'admin')).rejects.toBeInstanceOf(ForbiddenException);
            expect(repository.save).not.toHaveBeenCalled();
        });

        it('403 and nothing saved when a relation changes its phase', async () => {
            await expect(service.update(1, {
                projectPhasesRelations: [{ id: 20, phaseId: 77 }],
            } as unknown as UpdateTaskProjectDto, 'admin')).rejects.toBeInstanceOf(ForbiddenException);
            expect(repository.save).not.toHaveBeenCalled();
        });

        it('own rows plus a new row are saved with projectId forced and nested project objects dropped', async () => {
            await service.update(1, {
                taskProjectPermissions: [{ id: 10, projectId: 2, userId: 7, project: { id: 2 } }, { userId: 8, projectId: 2 }],
                projectPhasesRelations: [{ id: 20, projectId: 2, phaseId: 30, project: { id: 2 } }, { phaseId: 30, orderId: 2 }],
            } as unknown as UpdateTaskProjectDto, 'admin');
            expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({
                taskProjectPermissions: [{ id: 10, projectId: 1, userId: 7 }, { userId: 8, projectId: 1 }],
                projectPhasesRelations: [{ id: 20, projectId: 1, phaseId: 30 }, { phaseId: 30, orderId: 2, projectId: 1 }],
            }));
        });

        describe('as a write-level member', () => {
            beforeEach(() => {
                repository.findOne.mockResolvedValue({ id: 1, companyId: 4, name: 'old', description: 'd' } as TaskProject);
            });

            it('saves a reorder of the existing relations', async () => {
                await service.update(1, {
                    projectPhasesRelations: [{ id: 20, phaseId: 30, orderId: 5 }],
                } as unknown as UpdateTaskProjectDto, 'write');
                expect(repository.save).toHaveBeenCalledWith({
                    id: 1, companyId: 4, name: 'old', description: 'd',
                    projectPhasesRelations: [{ id: 20, phaseId: 30, projectId: 1, orderId: 5 }],
                });
            });

            it('saves the whole object when only the order differs', async () => {
                await service.update(1, {
                    id: 1, name: 'old', description: 'd',
                    taskProjectPermissions: [{ id: 10, userId: 7, permission: 'admin' }],
                    projectPhasesRelations: [{ id: 20, phaseId: 30, orderId: 5 }],
                } as unknown as UpdateTaskProjectDto, 'write');
                expect(repository.save).toHaveBeenCalledTimes(1);
            });

            it('403 and nothing saved when renaming', async () => {
                await expect(service.update(1, { name: 'new' } as unknown as UpdateTaskProjectDto, 'write'))
                    .rejects.toBeInstanceOf(ForbiddenException);
                expect(repository.save).not.toHaveBeenCalled();
            });

            it('403 and nothing saved when adding a member', async () => {
                await expect(service.update(1, {
                    taskProjectPermissions: [{ id: 10, userId: 7, permission: 'admin' }, { userId: 8, permission: 'read' }],
                } as unknown as UpdateTaskProjectDto, 'write')).rejects.toBeInstanceOf(ForbiddenException);
                expect(repository.save).not.toHaveBeenCalled();
            });

            it('403 for a read level (defence in depth)', async () => {
                await expect(service.update(1, {
                    projectPhasesRelations: [{ id: 20, phaseId: 30, orderId: 5 }],
                } as unknown as UpdateTaskProjectDto, 'read')).rejects.toBeInstanceOf(ForbiddenException);
            });
        });
    });

    describe('response is the reloaded project (same relations as GET /:id)', () => {
        const reloaded = {
            id: 1,
            companyId: 4,
            name: 'p',
            projectPhasesRelations: [{ id: 20, projectId: 1, phaseId: 30, orderId: 1, phase: { id: 30, name: 'ToDo' } }],
            taskProjectPermissions: [{ id: 10, projectId: 1, userId: 7, permission: 'admin', user: { id: 7, firstName: 'Test' } }],
        } as unknown as TaskProject;

        beforeEach(() => {
            repository.findOne.mockResolvedValue({ id: 1, companyId: 4, name: 'old' } as TaskProject);
            repository.loadWriteContext.mockResolvedValue(context({
                projectId: 1,
                ownRelationPhaseIds: new Map([[20, 30]]),
                linkedPhaseIds: new Set([30]),
                ownPermissionIds: new Set([10]),
            }));
            repository.getOneWithRelations.mockResolvedValue(reloaded);
        });

        it('update returns getOneWithRelations(id) with phase and user objects', async () => {
            const result = await service.update(1, {
                projectPhasesRelations: [{ id: 20, orderId: 1, phase: { id: 30 } }],
            } as unknown as UpdateTaskProjectDto, 'admin');
            expect(repository.save).toHaveBeenCalled();
            expect(repository.getOneWithRelations).toHaveBeenCalledWith(1);
            expect(result).toBe(reloaded);
            expect(result.projectPhasesRelations[0].phase).toEqual({ id: 30, name: 'ToDo' });
            expect(result.taskProjectPermissions[0].user).toEqual({ id: 7, firstName: 'Test' });
        });

        it('create returns getOneWithRelations(newId)', async () => {
            repository.create.mockResolvedValue({ id: 1 } as TaskProject);
            const result = await service.create({ name: 'p', key: 'PRJ' } as unknown as CreateTaskProjectDto, caller);
            expect(repository.getOneWithRelations).toHaveBeenCalledWith(1);
            expect(result).toBe(reloaded);
        });
    });

    describe('tasks socket project rooms', () => {
        beforeEach(() => {
            repository.findOne.mockResolvedValue({ id: 1, companyId: 4, name: 'old' } as TaskProject);
            repository.loadWriteContext.mockResolvedValue(context({ projectId: 1, ownPermissionIds: new Set([10]) }));
        });

        it('resyncs the new project room after create, so the creator joins it', async () => {
            repository.loadWriteContext.mockResolvedValue(context());
            repository.create.mockResolvedValue({ id: 6 } as TaskProject);
            await service.create({ name: 'p', key: 'PRJ' } as unknown as CreateTaskProjectDto, caller);
            expect(gateway.resyncProjectRoom).toHaveBeenCalledWith(6);
        });

        it('resyncs the project room when an update changes the members', async () => {
            await service.update(1, { taskProjectPermissions: [{ id: 10, userId: 8 }] } as unknown as UpdateTaskProjectDto, 'admin');
            expect(gateway.resyncProjectRoom).toHaveBeenCalledWith(1);
        });

        it('does not resync for an update that leaves the members alone', async () => {
            await service.update(1, { name: 'new' } as unknown as UpdateTaskProjectDto, 'admin');
            expect(gateway.resyncProjectRoom).not.toHaveBeenCalled();
        });

        it('a failing resync does not fail the saved write', async () => {
            gateway.resyncProjectRoom.mockRejectedValue(new Error('adapter down'));
            await expect(service.update(1, {
                taskProjectPermissions: [{ id: 10, userId: 8 }],
            } as unknown as UpdateTaskProjectDto, 'admin')).resolves.toBeDefined();
        });
    });

    describe('findAll', () => {
        it('delegates to getForCaller', async () => {
            repository.getForCaller.mockResolvedValue([{ id: 1 } as TaskProject]);
            await expect(service.findAll(caller)).resolves.toEqual([{ id: 1 }]);
            expect(repository.getForCaller).toHaveBeenCalledWith(caller);
        });
    });

    describe('Project key races', () => {
        // What the pg driver raises (TypeORM's QueryFailedError copies code/constraint) when two
        // writes pass isKeyTaken at once and the unique index rejects the second.
        const uniqueViolation = (constraint: string) => Object.assign(new Error('duplicate key value'), { code: '23505', constraint });
        const admin: Caller = { ...caller, role: Role.Admin };

        beforeEach(() => {
            repository.loadWriteContext.mockResolvedValue(context({ projectId: 1 }));
            repository.isKeyTaken.mockResolvedValue(false);
        });

        it('a create losing the race on the key index → 409', async () => {
            repository.create.mockRejectedValue(uniqueViolation('taskProject_companyId_key_uq'));
            await expect(service.create({ name: 'p', key: 'PRJ' } as unknown as CreateTaskProjectDto, caller))
                .rejects.toBeInstanceOf(ConflictException);
        });

        it('a key correction losing the race on the previous-key index → 409', async () => {
            repository.findOne.mockResolvedValue({ id: 1, companyId: 4, name: 'p', key: 'PRJ', keyChangeable: true } as TaskProject);
            repository.save.mockRejectedValue(uniqueViolation('taskProject_companyId_previousKey_uq'));
            await expect(service.update(1, { key: 'APP' } as unknown as UpdateTaskProjectDto, 'admin', admin))
                .rejects.toBeInstanceOf(ConflictException);
        });

        it('any other database error is passed on unchanged', async () => {
            const other = uniqueViolation('some_other_uq');
            repository.create.mockRejectedValue(other);
            await expect(service.create({ name: 'p', key: 'PRJ' } as unknown as CreateTaskProjectDto, caller)).rejects.toBe(other);
        });
    });
});
