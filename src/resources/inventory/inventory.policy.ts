import { Injectable } from '@nestjs/common';
import { Role } from '@tslen-workhub/shared';
import { ResourcePolicyFor } from '../../common/access/access.decorators';
import { Caller, Owner, ResourcePolicy } from '../../common/access/access.types';
import { InventoryRepository } from './inventory.repository';

/** An inventory item belongs to its company; only its admins and managers touch it. */
@Injectable()
@ResourcePolicyFor('inventory')
export class InventoryPolicy implements ResourcePolicy<Owner> {
    constructor (private readonly repository: InventoryRepository) {}

    async resolve (id: number): Promise<Owner | null> {
        const item = await this.repository.findOne(id);
        return item ? { companyId: item.companyId } : null;
    }

    can (caller: Caller): boolean {
        return caller.role === Role.Admin || caller.role === Role.Manager;
    }
}
