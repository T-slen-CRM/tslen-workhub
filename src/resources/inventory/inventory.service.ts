import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { BaseAbstractService } from '../../common/services/base/base.abstract.service';
import { Inventory } from './entities/inventory.entity';
import { InventoryRepository } from './inventory.repository';
import { ErrorService } from '../../common/services/error/error.service';
import { Caller } from '../../common/access/access.types';
import { referencedUserIds, sanitizeInventoryWrite } from './inventory-write.sanitizer';

@Injectable()
export class InventoryService extends BaseAbstractService<Inventory> {
    constructor (
        protected readonly repository: InventoryRepository,
        protected readonly errorService: ErrorService,
    ) {
        super(repository, errorService);
        this.currentRepository = repository;
    }

    /** The item always belongs to the caller's company; the body is reduced to the allowlist. */
    async createInventory (body: unknown, caller: Caller): Promise<Inventory> {
        if (caller.companyId === null) {
            throw new ForbiddenException();
        }
        const ctx = await this.repository.loadWriteContext(null, caller.companyId, referencedUserIds(body));
        const clean = sanitizeInventoryWrite(body, ctx);
        return this.repository.createOneWithHistory({ ...clean, companyId: caller.companyId });
    }

    async findAllInventory (companyId: number | null | 'all'): Promise<Inventory[]> {
        return this.repository.findAllForCompany(companyId);
    }

    async getInventoryWithHistory (id: number): Promise<Inventory> {
        return this.repository.getOneWithHistory(id);
    }

    /** Allowlisted fields only; the stored company and the URL id win. */
    async updateInventoryWithHistory (id: number, body: unknown): Promise<Inventory> {
        const item = await this.repository.findOne(id);
        if (!item) {
            throw new NotFoundException();
        }
        const ctx = await this.repository.loadWriteContext(id, item.companyId, referencedUserIds(body));
        const clean = sanitizeInventoryWrite(body, { ...ctx, currentHolderId: item.userId });
        return this.repository.updateOneWithHistory(id, clean);
    }
}
