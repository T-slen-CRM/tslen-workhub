import { TestBed } from '@automock/jest';
import { BadRequestException } from '@nestjs/common';
import { NotificationsService } from '../../../../src/resources/notifications/notifications.service';
import { NotificationsRepository } from '../../../../src/resources/notifications/notifications.repository';
import { Notification } from '../../../../src/resources/notifications/entities/notification.entity';

describe('NotificationsService', () => {
    let service: NotificationsService;
    let repository: jest.Mocked<NotificationsRepository>;

    beforeEach(() => {
        const { unit, unitRef } = TestBed.create(NotificationsService).compile();
        service = unit;
        repository = unitRef.get(NotificationsRepository);
    });

    describe('findAllForUser', () => {
        it('delegates to NotificationsRepository.findAllForUser', async () => {
            const notifications = [{ id: 1 }] as Notification[];
            repository.findAllForUser.mockResolvedValue(notifications);

            const result = await service.findAllForUser(7);

            expect(repository.findAllForUser).toHaveBeenCalledWith(7);
            expect(result).toBe(notifications);
        });
    });

    describe('createForUser', () => {
        it('creates an unread notification for the given user', async () => {
            const created = { id: 1, userId: 7, title: 'New message', message: 'hi', isRead: 0, link: null } as Notification;
            repository.create.mockResolvedValue(created);

            const result = await service.createForUser(7, 'New message', 'hi');

            expect(repository.create).toHaveBeenCalledWith({ userId: 7, title: 'New message', message: 'hi', isRead: 0, link: null });
            expect(result).toBe(created);
        });

        it('creates a notification with a deep link when one is given', async () => {
            const created = { id: 2, userId: 7, title: 'Assigned', message: 'hi', isRead: 0, link: 'https://example.com/pages/tasks-list/3' } as Notification;
            repository.create.mockResolvedValue(created);

            const result = await service.createForUser(7, 'Assigned', 'hi', 'https://example.com/pages/tasks-list/3');

            expect(repository.create).toHaveBeenCalledWith({
                userId: 7,
                title: 'Assigned',
                message: 'hi',
                isRead: 0,
                link: 'https://example.com/pages/tasks-list/3',
            });
            expect(result).toBe(created);
        });
    });

    describe('markManyAsRead', () => {
        it('delegates to NotificationsRepository.markManyAsRead', async () => {
            await service.markManyAsRead([1, 2, 3]);

            expect(repository.markManyAsRead).toHaveBeenCalledWith([1, 2, 3]);
        });
    });

    describe('clearMany', () => {
        it('deletes each given id', async () => {
            repository.delete.mockResolvedValue(undefined as never);

            await service.clearMany([1, 2]);

            expect(repository.delete).toHaveBeenCalledWith(1);
            expect(repository.delete).toHaveBeenCalledWith(2);
        });
    });

    describe('createBroadcast', () => {
        it('saves when every recipient is an active user of the Company', async () => {
            const notifications = [{ id: 1 }, { id: 2 }] as Notification[];
            repository.countActiveRecipients.mockResolvedValue(2);
            repository.createMany.mockResolvedValue(notifications);

            const dtos = [{ userId: 1, title: 't', message: 'm' }, { userId: 2, title: 't', message: 'm' }, { userId: 1, title: 'u', message: 'm' }];
            const result = await service.createBroadcast(dtos, 4);

            expect(repository.countActiveRecipients).toHaveBeenCalledWith([1, 2], 4);
            expect(repository.createMany).toHaveBeenCalledWith(dtos);
            expect(result).toBe(notifications);
        });

        it('400 and nothing saved when a recipient is outside the Company, inactive or unknown', async () => {
            repository.countActiveRecipients.mockResolvedValue(1);
            await expect(service.createBroadcast([{ userId: 1, title: 't', message: 'm' }, { userId: 99, title: 't', message: 'm' }], 4))
                .rejects.toBeInstanceOf(BadRequestException);
            expect(repository.createMany).not.toHaveBeenCalled();
        });

        it('an empty batch saves nothing and queries nothing', async () => {
            await expect(service.createBroadcast([], 4)).resolves.toEqual([]);
            expect(repository.countActiveRecipients).not.toHaveBeenCalled();
            expect(repository.createMany).not.toHaveBeenCalled();
        });

        it('400 for a caller without a Company', async () => {
            await expect(service.createBroadcast([{ userId: 1, title: 't', message: 'm' }], null)).rejects.toBeInstanceOf(BadRequestException);
        });

        it('400 for a non-integer recipient', async () => {
            await expect(service.createBroadcast([{ userId: 'x' as never, title: 't', message: 'm' }], 4)).rejects.toBeInstanceOf(BadRequestException);
        });
    });
});
