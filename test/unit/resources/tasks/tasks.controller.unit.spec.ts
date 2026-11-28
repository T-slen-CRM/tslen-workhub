import { TasksController } from '../../../../src/resources/tasks/tasks.controller';
import { TestBed } from '@automock/jest';
import { mockUser } from '../../../shared/users';
import { mockedTask } from '../../../shared/task';
import { TaskAttachments } from '../../../../src/resources/tasks/entities/task-attachments.entity';
import { Reflector } from '@nestjs/core';
import { Role } from '@tslen-workhub/shared';
import { Caller } from '../../../../src/common/access/access.types';
import { ACCESS_KEY, AUTH_ONLY_KEY, TENANT_LIST_KEY } from '../../../../src/common/access/access.decorators';
import { TasksService } from '../../../../src/resources/tasks/tasks.service';
import { AuditLogService, ITaskHistoryEntry } from '../../../../src/resources/audit-log/audit-log.service';

const caller: Caller = { id: mockUser.id, role: Role.User, companyId: mockUser.companyId, email: 'u@example.com' };

describe('TasksController', () => {
    let controller: TasksController;
    let auditLogService: AuditLogService;
    let tasksService: jest.Mocked<TasksService>;

    beforeEach(async () => {
        const { unit, unitRef } = TestBed.create(TasksController).compile();
        controller = unit;
        auditLogService = unitRef.get(AuditLogService);
        tasksService = unitRef.get(TasksService);
    });

    it('should be defined', () => {
        expect(controller).toBeDefined();
    });
    it('findAll lists only the caller\'s tasks', async () => {
        const mockResponse = [mockedTask];
        tasksService.findAllForCaller.mockResolvedValue(mockResponse as never);
        const result = await controller.findAll(caller);
        expect(tasksService.findAllForCaller).toHaveBeenCalledWith(caller);
        expect(result).toEqual(mockResponse);
    });
    it('should call findOne', async () => {
        const mockResponse = mockedTask;
        tasksService.findOneById.mockResolvedValue(mockResponse as never);
        const result = await controller.findOne(caller, 1);
        expect(tasksService.findOneById).toHaveBeenCalledWith(1, caller);
        expect(result).toEqual(mockResponse);
    });
    it('should call uploadFile', async () => {
        const mockedAttachments = [{
            "extension": "image/jpeg",
            "name": "1_1727430410441_w6kkyh4mpng",
            "originName": "1_test.jpg",
            "type": "image/jpeg",
            "url": "url"
        }] as TaskAttachments[];
        const mockFile = { originalname: 'test', buffer: Buffer.from('test') } as unknown as Express.Multer.File[];
        tasksService.uploadFiles.mockResolvedValue(mockedAttachments);
        const result = await controller.uploadFile(caller, mockFile, 1);
        expect(tasksService.uploadFiles).toHaveBeenCalledWith(caller, 1, mockFile);
        expect(result).toEqual(mockedAttachments);

    });
    it('forwards to AuditLogService.findTaskHistory when getting a task\'s history', async () => {
        const mockResponse = [{ id: '1:title', field: 'title' }] as unknown as ITaskHistoryEntry[];
        jest.spyOn(auditLogService, 'findTaskHistory').mockResolvedValue(mockResponse);

        const result = await controller.getHistory(1);

        expect(auditLogService.findTaskHistory).toHaveBeenCalledWith(1);
        expect(result).toEqual(mockResponse);
    });
    it('should call deleteAttachment', async () => {
        jest.spyOn(controller, 'deleteAttachment').mockResolvedValue(undefined);

        await controller.deleteAttachment(2);

        expect(controller.deleteAttachment).toHaveBeenCalledWith(2);
    });

    describe('access declarations', () => {
        const reflector = new Reflector();
        const handler = (name: keyof TasksController) => TasksController.prototype[name] as () => unknown;

        it('scopes the list to the caller', () => {
            expect(reflector.get(TENANT_LIST_KEY, handler('findAll'))).toBe(true);
        });
        it('needs task read for a single task and its history', () => {
            expect(reflector.get(ACCESS_KEY, handler('findOne'))).toEqual({ resource: 'task', action: 'read', source: 'param', key: 'id' });
            expect(reflector.get(ACCESS_KEY, handler('getHistory'))).toEqual({ resource: 'task', action: 'read', source: 'param', key: 'id' });
        });
        it('lets any authenticated caller upload', () => {
            expect(reflector.get(AUTH_ONLY_KEY, handler('uploadFile'))).toBe(true);
        });
        it('needs taskAttachment delete to delete an attachment', () => {
            expect(reflector.get(ACCESS_KEY, handler('deleteAttachment'))).toEqual({ resource: 'taskAttachment', action: 'delete', source: 'param', key: 'id' });
        });
    });
});
