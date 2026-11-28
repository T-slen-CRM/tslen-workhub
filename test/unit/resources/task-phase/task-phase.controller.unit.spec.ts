import { TaskPhaseController } from '../../../../src/resources/task-phase/task-phase.controller';
import { TaskPhaseService } from '../../../../src/resources/task-phase/task-phase.service';
import { TestBed } from '@automock/jest';
import { Reflector } from '@nestjs/core';
import { Role } from '@tslen-workhub/shared';
import { mockedTaskPhase } from '../../../shared/task-phase';
import { TaskPhase } from '../../../../src/resources/task-phase/entities/task-phase.entity';
import { Caller } from '../../../../src/common/access/access.types';
import { ACCESS_KEY, TENANT_LIST_KEY } from '../../../../src/common/access/access.decorators';

const caller: Caller = { id: 1, role: Role.User, companyId: 1, email: 'u@example.com' };

describe('TaskPhaseController', () => {
    let controller: TaskPhaseController;
    let service: jest.Mocked<TaskPhaseService>;
    const reflector = new Reflector();

    beforeEach(async () => {
        const { unit, unitRef } = TestBed.create(TaskPhaseController).compile();
        controller = unit;
        service = unitRef.get(TaskPhaseService);
    });

    it('declares access on every route', () => {
        const proto = TaskPhaseController.prototype;
        expect(reflector.get(ACCESS_KEY, proto.create)).toEqual(expect.objectContaining({ resource: 'taskPhase', action: 'create', source: 'body' }));
        expect(reflector.get(TENANT_LIST_KEY, proto.findAll)).toBe(true);
        expect(reflector.get(ACCESS_KEY, proto.update)).toEqual(expect.objectContaining({ resource: 'taskPhase', action: 'write' }));
        expect(reflector.get(ACCESS_KEY, proto.remove)).toEqual(expect.objectContaining({ resource: 'taskPhase', action: 'delete' }));
    });

    it('create passes the body and caller', async () => {
        service.create.mockResolvedValue(mockedTaskPhase as unknown as TaskPhase);
        await expect(controller.create(caller, mockedTaskPhase)).resolves.toEqual(mockedTaskPhase);
        expect(service.create).toHaveBeenCalledWith(mockedTaskPhase, caller);
    });

    it('findAll lists for the caller', async () => {
        service.findAll.mockResolvedValue([mockedTaskPhase] as unknown as TaskPhase[]);
        await expect(controller.findAll(caller)).resolves.toEqual([mockedTaskPhase]);
        expect(service.findAll).toHaveBeenCalledWith(caller);
    });

    it('update passes id, body and caller', async () => {
        service.updatePhase.mockResolvedValue(mockedTaskPhase as unknown as TaskPhase);
        await expect(controller.update(caller, 1, mockedTaskPhase)).resolves.toEqual(mockedTaskPhase);
        expect(service.updatePhase).toHaveBeenCalledWith(1, mockedTaskPhase, caller);
    });

    it('remove deletes by id', async () => {
        service.delete.mockResolvedValue({ affected: 1, raw: [] });
        await expect(controller.remove(1)).resolves.toEqual({ affected: 1, raw: [] });
        expect(service.delete).toHaveBeenCalledWith(1);
    });
});
