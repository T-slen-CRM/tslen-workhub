import { EventsByUserController } from '../../../../src/resources/events-by-user/events-by-user.controller';
import { EventsByUserService } from '../../../../src/resources/events-by-user/events-by-user.service';
import { TestBed } from '@automock/jest';
import { mockedDateRangeDto, mockedEventByUser } from '../../../shared/event-by-user';
import { mockUser } from '../../../shared/users';
import { DeleteResult } from 'typeorm';
import { CreateEventsByUserDto } from '../../../../src/resources/events-by-user/dto/create-events-by-user.dto';
import { EventsByUser } from '../../../../src/resources/events-by-user/entities/events-by-user.entity';
import { Users } from '../../../../src/resources/users/entities/users.entity';
import { Role } from '@tslen-workhub/shared';
import { Caller } from '../../../../src/common/access/access.types';
import { ACCESS_KEY, TENANT_LIST_KEY } from '../../../../src/common/access/access.decorators';

const staffCaller: Caller = { id: 1, role: Role.Manager, companyId: 1, email: 'm@example.com' };
const userCaller: Caller = { id: 2, role: Role.User, companyId: 1, email: 'u@example.com' };

describe('EventsByUserController', () => {
    let controller: EventsByUserController;

    let eventByUserService: jest.Mocked<EventsByUserService>;

    beforeAll(async () => {
        const { unit, unitRef } = TestBed.create(EventsByUserController).compile();
        controller = unit;
        eventByUserService = unitRef.get(EventsByUserService);
    });

    it('should be defined', () => {
        expect(controller).toBeDefined();
    });

    it('should call eventByUserService.getEventsByMonth', async () => {
        const mockResponse = [mockedEventByUser];

        jest.spyOn(eventByUserService, 'getEventsByMonth').mockResolvedValue(mockResponse as unknown as EventsByUser[]);

        const result = await controller.getEventsByMonth(mockUser as unknown as Users, mockedDateRangeDto);
        expect(eventByUserService.getEventsByMonth).toHaveBeenCalled();
        expect(result).toEqual(mockResponse);
    });

    it('should call eventByUserService.getAbsentToday', async () => {
        const mockResponse = [mockedEventByUser];

        jest.spyOn(eventByUserService, 'getAbsentToday').mockResolvedValue(mockResponse as unknown as EventsByUser[]);

        const result = await controller.getAbsentToday(mockUser as unknown as Users);
        expect(eventByUserService.getAbsentToday).toHaveBeenCalled();
        expect(result).toEqual(mockResponse);
    });

    it('should call eventByUserService.create', async () => {
        const createDTO: CreateEventsByUserDto = Object.assign({ googleTimezone: 'Europe/Madrid' }, mockedEventByUser);
        const mockResponse = mockedEventByUser;

        jest.spyOn(eventByUserService, 'create').mockResolvedValue(mockResponse as unknown as EventsByUser);

        const result = await controller.create(createDTO, mockUser as unknown as Users, staffCaller);
        expect(eventByUserService.create).toHaveBeenCalled();
        expect(result).toEqual(mockResponse);
    });
    it('should call eventByUserService.update', async () => {
        const mockResponse = mockedEventByUser;

        jest.spyOn(eventByUserService, 'update').mockResolvedValue(mockResponse as unknown as EventsByUser);

        const result = await controller.update(1, mockedEventByUser, staffCaller);
        expect(eventByUserService.update).toHaveBeenCalled();
        expect(result).toEqual(mockResponse);
    });
    it('should call eventByUserService.delete', async () => {
        const mockResponse = { affected: 1 } as DeleteResult;

        jest.spyOn(eventByUserService, 'delete').mockResolvedValue(mockResponse);

        const result = await controller.delete(1);
        expect(eventByUserService.delete).toHaveBeenCalled();
        expect(result).toEqual(mockResponse);
    });
    it('should call eventByUserService.getPending', async () => {
        const mockResponse = [mockedEventByUser];

        jest.spyOn(eventByUserService, 'getPending').mockResolvedValue(mockResponse as unknown as EventsByUser[]);

        const result = await controller.getPending(mockUser as unknown as Users);
        expect(eventByUserService.getPending).toHaveBeenCalled();
        expect(result).toEqual(mockResponse);
    });
    it('should call eventByUserService.approveEvent', async () => {
        const mockResponse = { status: 'ok' };

        jest.spyOn(eventByUserService, 'approveDisapproveEvent').mockResolvedValue(mockResponse);

        const result = await controller.approveEvent('token');
        expect(eventByUserService.approveDisapproveEvent).toHaveBeenCalled();
        expect(result).toEqual(mockResponse);
    });
    it('should call eventByUserService.disapproveEvent', async () => {
        const mockResponse = { status: 'ok' };

        jest.spyOn(eventByUserService, 'approveDisapproveEvent').mockResolvedValue(mockResponse);

        const result = await controller.disapproveEvent('token');
        expect(eventByUserService.approveDisapproveEvent).toHaveBeenCalled();
        expect(result).toEqual(mockResponse);
    });

    describe('self-approval and reassignment', () => {
        beforeEach(() => {
            (eventByUserService.create as jest.Mock).mockReset();
            (eventByUserService.update as jest.Mock).mockReset();
        });

        it('update by a non-Staff owner drops approval fields, id and userId', async () => {
            await controller.update(5, { id: 9, userId: 7, approved: 1, requestType: 'vacation', title: 't' } as never, userCaller);
            expect(eventByUserService.update).toHaveBeenCalledWith(5, { title: 't' }, { byStaff: false });
        });

        it('update tells the service whether the caller is Staff (a superadmin counts)', async () => {
            await controller.update(5, { title: 't' } as never, staffCaller);
            expect(eventByUserService.update).toHaveBeenCalledWith(5, { title: 't' }, { byStaff: true });
            await controller.update(5, { title: 't' } as never, { ...staffCaller, role: Role.Superadmin });
            expect(eventByUserService.update).toHaveBeenLastCalledWith(5, { title: 't' }, { byStaff: true });
        });

        it('create of a request by a non-Staff user starts unapproved', async () => {
            await controller.create({ isRequest: true, approved: 1 } as never, mockUser as unknown as Users, userCaller);
            expect(eventByUserService.create).toHaveBeenCalledWith({ isRequest: true, approved: 0 }, mockUser);
        });
    });

    describe('access declarations', () => {
        const meta = (key: string, handler: string) => Reflect.getMetadata(key, (EventsByUserController.prototype as any)[handler]);
        it.each([['create', 'create'], ['update', 'write'], ['delete', 'delete']])('%s is @Access(event, %s)', (handler, action) => {
            expect(meta(ACCESS_KEY, handler)).toMatchObject({ resource: 'event', action });
        });
        it.each(['getEventsByMonth', 'getAbsentToday', 'getPending'])('%s is @TenantList', (handler) => {
            expect(meta(TENANT_LIST_KEY, handler)).toBe(true);
        });
    });
});
