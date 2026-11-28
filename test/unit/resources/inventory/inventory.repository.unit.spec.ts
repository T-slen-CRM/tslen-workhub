import { Repository } from 'typeorm';
import { Users } from '../../../../src/resources/users/entities/users.entity';
import { InventoryRepository } from '../../../../src/resources/inventory/inventory.repository';
import { Inventory } from '../../../../src/resources/inventory/entities/inventory.entity';
import { InventoryByUserHistory } from '../../../../src/resources/inventory/entities/inventory-by-user-history.entity';
import { CreateInventoryDto } from '../../../../src/resources/inventory/dto/create-inventory.dto';
import { UpdateInventoryDto } from '../../../../src/resources/inventory/dto/update-inventory.dto';

const makeInventoryEntity = (p: Partial<Inventory> = {}): Inventory =>
    Object.assign(new Inventory(), {
        id: 1,
        name: 'Laptop',
        userId: 10,
        description: 'Test item',
        serialNumber: 'SN-0001',
        category: 'OTHER',
        location: 'HQ',
        department: 'IT',
        subDivision: 'Team A',
        price: '1000',
        warrantyDate: '2030-01-01',
        code: 'INV-0001',
        inventoryByUserHistory: [],
        user: null,
        ...p,
    });

const makeCreateDto = (p: Partial<CreateInventoryDto> = {}): CreateInventoryDto => ({
    id: null,
    name: 'MacBook',
    userId: 5,
    description: 'x',
    serialNumber: 'SN',
    category: 'IT',
    location: 'HQ',
    department: 'IT',
    subDivision: 'Dev',
    price: '1',
    warrantyDate: '2030-01-01',
    code: 'INV',
    inventoryByUserHistory: [],
    user: null,
    ...p,
});

const makeUpdateDto = (p: Partial<UpdateInventoryDto> = {}): UpdateInventoryDto => ({
    userId: 11,
    ...p,
});

function createRepoMock<T> (): jest.Mocked<Repository<T>> {
    return {
        find: jest.fn(),
        findOne: jest.fn(),
        save: jest.fn(),
        insert: jest.fn(),
        createQueryBuilder: jest.fn(),
        manager: { find: jest.fn() },
    } as unknown as jest.Mocked<Repository<T>>;
}

describe('InventoryRepository (unit) — current simplified version', () => {
    let inventoryRepoORM: jest.Mocked<Repository<Inventory>>;
    let historyRepoORM: jest.Mocked<Repository<InventoryByUserHistory>>;
    const entityManager: unknown = {};
    let repo: InventoryRepository;

    beforeEach(() => {
        inventoryRepoORM = createRepoMock<Inventory>();
        historyRepoORM = createRepoMock<InventoryByUserHistory>();

        repo = new InventoryRepository(
            inventoryRepoORM,
            historyRepoORM,
          entityManager as any,
        );
    });

    afterEach(() => jest.clearAllMocks());

    describe('createOneWithHistory', () => {
        it('calls inventoryRepository.save(dto) and returns saved entity', async () => {
            const dto = makeCreateDto({ name: 'MacBook', userId: 5 });
            const saved = makeInventoryEntity({ id: 100, name: dto.name, userId: dto.userId });

            inventoryRepoORM.save.mockResolvedValue(saved);

            const result = await repo.createOneWithHistory(dto);

            expect(inventoryRepoORM.save).toHaveBeenCalledTimes(1);
            expect(inventoryRepoORM.save).toHaveBeenCalledWith(dto);
            expect(result).toStrictEqual(saved);
        });
    });

    describe('findAllForCompany', () => {
        it('filters by the company id', async () => {
            const list = [makeInventoryEntity({ id: 1 })];
            inventoryRepoORM.find.mockResolvedValue(list);

            const res = await repo.findAllForCompany(4);

            expect(inventoryRepoORM.find).toHaveBeenCalledWith({ where: { companyId: 4 } });
            expect(res).toStrictEqual(list);
        });

        it('returns every row for "all" (superadmin)', async () => {
            inventoryRepoORM.find.mockResolvedValue([]);
            await repo.findAllForCompany('all');
            expect(inventoryRepoORM.find).toHaveBeenCalledWith();
        });

        it('returns [] without querying for a null company (TypeORM would drop the null where-value)', async () => {
            await expect(repo.findAllForCompany(null)).resolves.toEqual([]);
            expect(inventoryRepoORM.find).not.toHaveBeenCalled();
        });
    });

    describe('loadWriteContext', () => {
        it('loads the active company users and this item history ids', async () => {
            const manager = (inventoryRepoORM as unknown as { manager: { find: jest.Mock } }).manager;
            manager.find
                .mockResolvedValueOnce([{ id: 7, isActive: 1, lastDayInCompany: null }])
                .mockResolvedValueOnce([{ id: 10, userId: 7 }]);

            const ctx = await repo.loadWriteContext(5, 4, [7, 999]);

            expect(manager.find).toHaveBeenNthCalledWith(1, Users, expect.objectContaining({
                where: { id: expect.anything(), companyId: 4, isActive: 1 },
            }));
            expect(manager.find).toHaveBeenNthCalledWith(2, InventoryByUserHistory, expect.objectContaining({
                where: { inventoryId: 5 },
            }));
            expect(ctx).toEqual({ inventoryId: 5, companyUserIds: new Set([7]), ownHistoryUsers: new Map([[10, 7]]) });
        });

        it('treats a user past their last day in the company as inactive', async () => {
            const manager = (inventoryRepoORM as unknown as { manager: { find: jest.Mock } }).manager;
            manager.find.mockResolvedValueOnce([
                { id: 7, isActive: 1, lastDayInCompany: new Date('2000-01-01') },
                { id: 8, isActive: 1, lastDayInCompany: new Date(Date.now() + 86_400_000) },
                { id: 9, isActive: 1, lastDayInCompany: null },
            ]);

            const ctx = await repo.loadWriteContext(null, 4, [7, 8, 9]);

            expect(ctx.companyUserIds).toEqual(new Set([8, 9]));
        });

        it('skips the queries it does not need (create, no users, no company)', async () => {
            const manager = (inventoryRepoORM as unknown as { manager: { find: jest.Mock } }).manager;
            const ctx = await repo.loadWriteContext(null, null, [7]);
            expect(manager.find).not.toHaveBeenCalled();
            expect(ctx).toEqual({ inventoryId: null, companyUserIds: new Set(), ownHistoryUsers: new Map() });
        });
    });

    describe('getOneWithHistory', () => {
        it('calls inventoryRepository.findOne({ where: { id } }) without relations', async () => {
            const item = makeInventoryEntity({ id: 7 });
            inventoryRepoORM.findOne.mockResolvedValue(item);

            const res = await repo.getOneWithHistory(7);

            expect(inventoryRepoORM.findOne).toHaveBeenCalledTimes(1);
            expect(inventoryRepoORM.findOne).toHaveBeenCalledWith({ where: { id: 7 } });
            expect(res).toStrictEqual(item);
        });
    });

    describe('updateOneWithHistory', () => {
        it('saves the payload with the URL id last, so a body id can never win', async () => {
            const dto = makeUpdateDto({ userId: 11, id: 999 });
            const expectedPayload = { ...dto, id: 5 };
            const saved = makeInventoryEntity({ id: 5, userId: 11 });

            inventoryRepoORM.save.mockResolvedValue(saved);

            const res = await repo.updateOneWithHistory(5, dto);

            expect(inventoryRepoORM.save).toHaveBeenCalledTimes(1);
            expect(inventoryRepoORM.save).toHaveBeenCalledWith(expectedPayload);
            expect(res).toStrictEqual(saved);
        });
    });
});
