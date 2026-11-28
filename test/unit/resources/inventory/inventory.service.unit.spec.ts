import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Role } from '@tslen-workhub/shared';
import { Caller } from '../../../../src/common/access/access.types';
import { TestBed } from '@automock/jest';
import { InventoryService } from '../../../../src/resources/inventory/inventory.service';
import { InventoryRepository } from '../../../../src/resources/inventory/inventory.repository';
import { Inventory } from '../../../../src/resources/inventory/entities/inventory.entity';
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
    name: 'Laptop',
    userId: 10,
    description: 'Desc',
    serialNumber: 'SN123',
    category: 'IT',
    location: 'HQ',
    department: 'IT',
    subDivision: 'Dev',
    price: '1000',
    warrantyDate: '2030-01-01',
    code: 'INV001',
    inventoryByUserHistory: [],
    user: null,
    ...p,
});

const makeUpdateDto = (p: Partial<UpdateInventoryDto> = {}): UpdateInventoryDto => ({
    userId: 99,
    ...p,
});

describe('InventoryService (unit)', () => {
    let service: InventoryService;
    let repo: jest.Mocked<InventoryRepository>;

    beforeAll(() => {
        const { unit, unitRef } = TestBed.create(InventoryService).compile();
        service = unit;
        repo = unitRef.get(InventoryRepository);
    });

    afterEach(() => jest.clearAllMocks());

    const caller: Caller = { id: 1, role: Role.Admin, companyId: 4, email: 'a@example.com' };
    const ctx = { inventoryId: null, companyUserIds: new Set([10]), ownHistoryUsers: new Map<number, number>() };

    it('createInventory() sanitizes the body and forces the caller company', async () => {
        const dto = makeCreateDto({ id: 99, userId: 10, user: { id: 1 } as never });
        const saved = makeInventoryEntity({ id: 101 });
        repo.loadWriteContext.mockResolvedValue(ctx);
        repo.createOneWithHistory.mockResolvedValue(saved);

        const result = await service.createInventory(dto, caller);

        expect(repo.loadWriteContext).toHaveBeenCalledWith(null, 4, [10]);
        const saveArg = repo.createOneWithHistory.mock.calls[0][0] as Record<string, unknown>;
        expect(saveArg.companyId).toBe(4);
        expect(saveArg.name).toBe(dto.name);
        expect(saveArg).not.toHaveProperty('id');
        expect(saveArg).not.toHaveProperty('user');
        expect(result).toStrictEqual(saved);
    });

    it('createInventory() 403s when the holder is not a user of the caller company', async () => {
        repo.loadWriteContext.mockResolvedValue({ ...ctx, companyUserIds: new Set<number>() });
        await expect(service.createInventory(makeCreateDto({ userId: 10 }), caller)).rejects.toThrow(ForbiddenException);
        expect(repo.createOneWithHistory).not.toHaveBeenCalled();
    });

    it('createInventory() refuses a caller without a company', async () => {
        await expect(service.createInventory(makeCreateDto(), { ...caller, companyId: null })).rejects.toThrow(ForbiddenException);
        expect(repo.createOneWithHistory).not.toHaveBeenCalled();
    });

    it('findAllInventory() calls repository.findAllForCompany with the scope', async () => {
        const list = [makeInventoryEntity({ id: 1 }), makeInventoryEntity({ id: 2 })];
        repo.findAllForCompany.mockResolvedValue(list);

        const result = await service.findAllInventory(4);
        expect(repo.findAllForCompany).toHaveBeenCalledWith(4);
        expect(result).toStrictEqual(list);
    });

    it('getInventoryWithHistory() calls repository.getOneWithHistory and returns the item', async () => {
        const item = makeInventoryEntity({ id: 42 });
        repo.getOneWithHistory.mockResolvedValue(item);

        const result = await service.getInventoryWithHistory(42);
        expect(repo.getOneWithHistory).toHaveBeenCalledWith(42);
        expect(result).toStrictEqual(item);
    });

    it('updateInventoryWithHistory() saves only allowlisted fields against the stored company', async () => {
        const updated = makeInventoryEntity({ id: 7, userId: 10 });
        repo.findOne.mockResolvedValue(makeInventoryEntity({ id: 7, companyId: 4 }));
        repo.loadWriteContext.mockResolvedValue({ ...ctx, inventoryId: 7 });
        repo.updateOneWithHistory.mockResolvedValue(updated);

        const result = await service.updateInventoryWithHistory(7, makeUpdateDto({ userId: 10, id: 999, companyId: 55 } as never));

        expect(repo.loadWriteContext).toHaveBeenCalledWith(7, 4, [10]);
        expect(repo.updateOneWithHistory).toHaveBeenCalledWith(7, { userId: 10 });
        expect(result).toStrictEqual(updated);
    });

    it('updateInventoryWithHistory() passes the item current holder to the sanitizer', async () => {
        repo.findOne.mockResolvedValue(makeInventoryEntity({ id: 7, companyId: 4, userId: 50 }));
        repo.loadWriteContext.mockResolvedValue({ ...ctx, inventoryId: 7, companyUserIds: new Set<number>() });
        repo.updateOneWithHistory.mockResolvedValue(makeInventoryEntity({ id: 7 }));
        await service.updateInventoryWithHistory(7, { name: 'n', userId: 50 });
        expect(repo.updateOneWithHistory).toHaveBeenCalledWith(7, { name: 'n', userId: 50 });
    });

    it('updateInventoryWithHistory() 403s for a holder outside the item company', async () => {
        repo.findOne.mockResolvedValue(makeInventoryEntity({ id: 7, companyId: 4 }));
        repo.loadWriteContext.mockResolvedValue({ ...ctx, inventoryId: 7, companyUserIds: new Set<number>() });
        await expect(service.updateInventoryWithHistory(7, makeUpdateDto({ userId: 99 }))).rejects.toThrow(ForbiddenException);
        expect(repo.updateOneWithHistory).not.toHaveBeenCalled();
    });

    it('updateInventoryWithHistory() 404s for a missing item', async () => {
        repo.findOne.mockResolvedValue(null);
        await expect(service.updateInventoryWithHistory(7, makeUpdateDto())).rejects.toThrow(NotFoundException);
    });

    it('createInventory() propagates the repository error', async () => {
        repo.loadWriteContext.mockResolvedValue(ctx);
        repo.createOneWithHistory.mockRejectedValue(new Error('boom'));

        await expect(service.createInventory(makeCreateDto({ name: 'Bad', userId: null }), caller)).rejects.toThrow('boom');
    });
});
