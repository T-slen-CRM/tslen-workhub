import { TestBed } from '@automock/jest';
import { ExternalProjectsController } from '../../../../src/resources/external-tasks/external-projects.controller';
import { ExternalTasksService } from '../../../../src/resources/external-tasks/external-tasks.service';
import { Users } from '../../../../src/resources/users/entities/users.entity';
import { mockUser } from '../../../shared/users';

describe('ExternalProjectsController', () => {
    let controller: ExternalProjectsController;
    let service: jest.Mocked<ExternalTasksService>;

    beforeEach(() => {
        const { unit, unitRef } = TestBed.create(ExternalProjectsController).compile();
        controller = unit;
        service = unitRef.get(ExternalTasksService);
    });

    describe('findAll', () => {
        it('delegates to ExternalTasksService.listProjects', async () => {
            const projects = [{ id: 7, name: 'Marketing', key: 'MAR', phases: [{ id: 14, name: 'ToDo' }] }];
            service.listProjects.mockResolvedValue(projects);

            const result = await controller.findAll(mockUser as unknown as Users);

            expect(service.listProjects).toHaveBeenCalledWith(mockUser);
            expect(result).toBe(projects);
        });
    });
});
