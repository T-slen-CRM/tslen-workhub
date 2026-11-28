import { BaseAbstractRepository } from '../../common/repositories/base/base.abstract.repository';
import { Inventory } from './entities/inventory.entity';
import { InventoryByUserHistory } from './entities/inventory-by-user-history.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { DeepPartial, EntityManager, In, Repository } from 'typeorm';
import { Users } from '../users/entities/users.entity';
import { InventoryWriteContext } from './inventory-write.sanitizer';
import { isUserActive } from '../users/utils/active-user-condition.util';

export class InventoryRepository extends BaseAbstractRepository<Inventory> {
    constructor (
     @InjectRepository(Inventory)
     private readonly inventoryRepository: Repository<Inventory>,
     @InjectRepository(InventoryByUserHistory)
     private readonly inventoryByUserHistoryRepository: Repository<InventoryByUserHistory>,
     private readonly entityManager: EntityManager ,
    ) {
        super(inventoryRepository);
    }
    public async createOneWithHistory (data: DeepPartial<Inventory>): Promise<Inventory> {
        return this.inventoryRepository.save(data);
    }

    /** 'all' is the superadmin view; a null company sees nothing (TypeORM drops a null where-value). */
    public async findAllForCompany (companyId: number | null | 'all'): Promise<Inventory[]> {
        if (companyId === 'all') {
            return this.inventoryRepository.find();
        }
        if (companyId === null) {
            return [];
        }
        return this.inventoryRepository.find({ where: { companyId } });
    }

    public async getOneWithHistory (id: number): Promise<Inventory> {
        return await this.inventoryRepository.findOne({ where: { id },
        });
    }

    /** The URL id is spread last so a body id can never re-target the save. */
    public async updateOneWithHistory (id: number, data: DeepPartial<Inventory>): Promise<Inventory> {
        return this.inventoryRepository.save({ ...data, id });
    }

    public async loadWriteContext (
        inventoryId: number | null,
        companyId: number | null,
        userIds: number[],
    ): Promise<InventoryWriteContext> {
        const manager = this.inventoryRepository.manager;
        const companyUsers = userIds.length > 0 && companyId !== null
            ? await manager.find(Users, {
                select: { id: true, isActive: true, lastDayInCompany: true },
                where: { id: In(userIds), companyId, isActive: 1 },
                loadEagerRelations: false,
            })
            : [];
        const history = inventoryId !== null
            ? await manager.find(InventoryByUserHistory, {
                select: { id: true, userId: true },
                where: { inventoryId },
                loadEagerRelations: false,
            })
            : [];
        return {
            inventoryId,
            companyUserIds: new Set(companyUsers.filter((user) => isUserActive(user)).map((user) => Number(user.id))),
            ownHistoryUsers: new Map(history.map((row) => [Number(row.id), Number(row.userId)] as [number, number])),
        };
    }
}
