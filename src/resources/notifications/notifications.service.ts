import { BadRequestException, Injectable } from '@nestjs/common';
import { BaseAbstractService } from '../../common/services/base/base.abstract.service';
import { NotificationsRepository } from './notifications.repository';
import { Notification } from './entities/notification.entity';

@Injectable()
export class NotificationsService extends BaseAbstractService<Notification> {
    constructor (
        protected readonly repository: NotificationsRepository
    ) {
        super(repository, null);
        this.currentRepository = repository;
    }

    findAllForUser (userId: number): Promise<Notification[]> {
        return this.repository.findAllForUser(userId);
    }

    createForUser (userId: number, title: string, message: string, link: string | null = null): Promise<Notification> {
        return this.repository.create({ userId, title, message, isRead: 0, link });
    }

    markManyAsRead (ids: number[]): Promise<void> {
        return this.repository.markManyAsRead(ids);
    }

    async clearMany (ids: number[]): Promise<void> {
        for (const id of ids) {
            await this.repository.delete(id);
        }
    }

    /**
     * Staff broadcast: every recipient must be an active user of the sender's
     * Company. One foreign, inactive or unknown recipient rejects the whole
     * batch (same 400 for all three, so other Companies' ids can't be probed).
     */
    async createBroadcast (notifications: Partial<Notification>[], companyId: number | null): Promise<Notification[]> {
        const recipients = [...new Set(notifications.map((n) => Number(n.userId)))];
        if (recipients.length === 0) {
            return [];
        }
        if (companyId === null || recipients.some((id) => !Number.isInteger(id))) {
            throw new BadRequestException('invalid recipient');
        }
        if (await this.repository.countActiveRecipients(recipients, companyId) !== recipients.length) {
            throw new BadRequestException('invalid recipient');
        }
        return this.repository.createMany(notifications);
    }
}
