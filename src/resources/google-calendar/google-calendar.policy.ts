import { Injectable } from '@nestjs/common';
import { Role } from '@tslen-workhub/shared';
import { ResourcePolicyFor } from '../../common/access/access.decorators';
import { AccessAction, Caller, Owner, ResourcePolicy } from '../../common/access/access.types';
import { GoogleCalendarRepository } from './google-calendar.repository';

export interface GoogleCalendarOwner extends Owner {
    userId: number;
}

const STAFF = new Set<Role>([Role.Admin, Role.Manager]);

/** A connected Google calendar belongs to its user; their Company's Staff may also disconnect it. */
@Injectable()
@ResourcePolicyFor('googleCalendar')
export class GoogleCalendarPolicy implements ResourcePolicy<GoogleCalendarOwner> {
    constructor (private readonly repository: GoogleCalendarRepository) {}

    resolve (id: number): Promise<GoogleCalendarOwner | null> {
        return this.repository.findOwner(id);
    }

    can (caller: Caller, owner: GoogleCalendarOwner, action: AccessAction): boolean {
        if (action === 'read' || action === 'delete') {
            return caller.id === owner.userId || STAFF.has(caller.role);
        }
        return false;
    }
}
