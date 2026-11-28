import { ForbiddenException } from '@nestjs/common';
import { TestBed } from '@automock/jest';
import { Role } from '@tslen-workhub/shared';
import { Caller } from '../../../../src/common/access/access.types';
import { TaskPhaseService } from '../../../../src/resources/task-phase/task-phase.service';
import { TaskPhaseRepository } from '../../../../src/resources/task-phase/task-phase.repository';
import { TaskProjectRepository } from '../../../../src/resources/task-project/task-project.repository';
import { ProjectAccessInfo } from '../../../../src/resources/task-project/project-access';
import { TaskPhase } from '../../../../src/resources/task-phase/entities/task-phase.entity';

const user: Caller = { id: 1, role: Role.User, companyId: 1, email: 'u@example.com' };
const superadmin: Caller = { id: 9, role: Role.Superadmin, companyId: null, email: 's@example.com' };

describe('TaskPhaseService', () => {
    let service: TaskPhaseService;
    let phases: jest.Mocked<TaskPhaseRepository>;
    let projects: jest.Mocked<TaskProjectRepository>;
    let infos: Record<number, ProjectAccessInfo>;

    beforeEach(async () => {
        const { unit, unitRef } = TestBed.create(TaskPhaseService).compile();
        service = unit;
        phases = unitRef.get(TaskPhaseRepository);
        projects = unitRef.get(TaskProjectRepository);
        infos = {
            10: { companyId: 1, isMember: true, level: 'write' },
            11: { companyId: 1, isMember: true, level: 'read' },
            20: { companyId: 2, isMember: false, level: null },
        };
        projects.findAccessInfo.mockImplementation(async (projectId: number) => infos[projectId] ?? null);
        projects.findAccessibleProjectIds.mockResolvedValue([10, 11]);
        phases.findRelations.mockResolvedValue([]);
        phases.create.mockImplementation(async (data) => ({ id: 5, ...data }) as TaskPhase);
        phases.save.mockImplementation(async (data) => data as TaskPhase);
        phases.findOneForProjects.mockResolvedValue({ id: 5, name: 'reloaded', tasks: [] } as unknown as TaskPhase);
    });

    it('findAll lists phases of the caller accessible projects', async () => {
        phases.findForProjects.mockResolvedValue([{ id: 5 } as TaskPhase]);
        await expect(service.findAll(user)).resolves.toEqual([{ id: 5 }]);
        expect(projects.findAccessibleProjectIds).toHaveBeenCalledWith(user);
        expect(phases.findForProjects).toHaveBeenCalledWith([10, 11]);
    });

    it('create saves only the sanitized body', async () => {
        await service.create({
            name: 'ToDo',
            tasks: [{ id: 7 }],
            taskProjectId: 20,
            projectPhasesRelations: [{ projectId: 10, orderId: 1, project: { id: 20 } }],
        } as never, user);
        expect(phases.create).toHaveBeenCalledWith({
            name: 'ToDo',
            projectPhasesRelations: [{ projectId: 10, orderId: 1 }],
        });
    });

    it('create in a project the caller only reads is 403 and saves nothing', async () => {
        await expect(service.create({ projectPhasesRelations: [{ projectId: 11 }] } as never, user))
            .rejects.toBeInstanceOf(ForbiddenException);
        expect(phases.create).not.toHaveBeenCalled();
    });

    it('superadmin writes as the admin of each project company', async () => {
        await service.create({ projectPhasesRelations: [{ projectId: 20 }] } as never, superadmin);
        expect(phases.create).toHaveBeenCalledWith({ projectPhasesRelations: [{ projectId: 20 }] });
    });

    it('update saves the sanitized body on this phase and answers with the reloaded phase', async () => {
        phases.findRelations.mockResolvedValue([{ id: 50, projectId: 10 }]);
        const result = await service.updatePhase(5, {
            id: 99,
            name: 'Done',
            tasks: [{ id: 7 }],
            projectPhasesRelations: [{ id: 50, projectId: 10, orderId: 2 }],
        } as never, user);
        expect(phases.save).toHaveBeenCalledWith({
            id: 5,
            name: 'Done',
            projectPhasesRelations: [{ id: 50, projectId: 10, phaseId: 5, orderId: 2 }],
        });
        expect(phases.findOneForProjects).toHaveBeenCalledWith(5, [10, 11]);
        expect(result).toEqual({ id: 5, name: 'reloaded', tasks: [] });
    });

    it('update re-pointing a relation of another phase is 403 and saves nothing', async () => {
        phases.findRelations.mockResolvedValue([{ id: 50, projectId: 10 }]);
        await expect(service.updatePhase(5, { projectPhasesRelations: [{ id: 60, projectId: 10 }] } as never, user))
            .rejects.toBeInstanceOf(ForbiddenException);
        expect(phases.save).not.toHaveBeenCalled();
    });

    it('update linking a project of another company is 403', async () => {
        phases.findRelations.mockResolvedValue([{ id: 50, projectId: 10 }]);
        infos[20] = { companyId: 2, isMember: true, level: 'admin' };
        await expect(service.updatePhase(5, { projectPhasesRelations: [{ id: 50, projectId: 10 }, { projectId: 20 }] } as never, user))
            .rejects.toBeInstanceOf(ForbiddenException);
        expect(phases.save).not.toHaveBeenCalled();
    });
});
