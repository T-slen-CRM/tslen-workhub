import { Injectable } from '@nestjs/common';
import { Role } from '@tslen-workhub/shared';
import { ResourcePolicyFor } from '../../common/access/access.decorators';
import { AccessAction, Caller, Owner, ResourcePolicy } from '../../common/access/access.types';
import { EventsByUserRepository } from './events-by-user.repository';

export interface EventOwner extends Owner {
    userId: number;
}

const STAFF = new Set<Role>([Role.Admin, Role.Manager]);

/**
 * A calendar event belongs to its user and, through them, their Company.
 * The owner and same-Company Staff read, change and delete it; anyone may
 * create one, always for themselves (the repository sets userId).
 */
@Injectable()
@ResourcePolicyFor('event')
export class EventPolicy implements ResourcePolicy<EventOwner> {
    constructor (private readonly repository: EventsByUserRepository) {}

    resolve (id: number): Promise<EventOwner | null> {
        return this.repository.findOwner(id);
    }

    can (caller: Caller, owner: EventOwner, action: AccessAction): boolean {
        if (action === 'create') {
            return true;
        }
        if (action === 'read' || action === 'write' || action === 'delete') {
            return caller.id === owner.userId || STAFF.has(caller.role);
        }
        return false;
    }
}
