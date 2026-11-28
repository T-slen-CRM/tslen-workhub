import { TestBed } from '@automock/jest';
import { Reflector } from '@nestjs/core';
import { InventoryController } from '../../../../src/resources/inventory/inventory.controller';
import { InventoryService } from '../../../../src/resources/inventory/inventory.service';
import { Inventory } from '../../../../src/resources/inventory/entities/inventory.entity';
import { CreateInventoryDto } from '../../../../src/resources/inventory/dto/create-inventory.dto';
import { UpdateInventoryDto } from '../../../../src/resources/inventory/dto/update-inventory.dto';
import { ROLES_KEY } from '../../../../src/common/guards/roles/roles.decorator';
import { Role } from '@tslen-workhub/shared';
import { Caller } from '../../../../src/common/access/access.types';
import { ACCESS_KEY, TENANT_LIST_KEY } from '../../../../src/common/access/access.decorators';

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

describe('InventoryController (unit)', () => {
    let controller: InventoryController;
    let service: jest.Mocked<InventoryService>;

    beforeAll(() => {
        const { unit, unitRef } = TestBed.create(InventoryController).compile();
        controller = unit;
        service = unitRef.get(InventoryService);
    });

    afterEach(() => jest.clearAllMocks());

    it('should be defined', () => {
        expect(controller).toBeDefined();
    });

    it('is gated to staff (Admin/Manager) at the controller level — closes the default-allow IDOR', () => {
        const roles = new Reflector().get<Role[]>(ROLES_KEY, InventoryController);
        expect(roles).toEqual([Role.Admin, Role.Manager]);
    });

    const admin: Caller = { id: 1, role: Role.Admin, companyId: 4, email: 'a@example.com' };

    it('create() passes the caller to service.createInventory', async () => {
        const dto = makeCreateDto({ name: 'Laptop', userId: 10 });
        const saved = makeInventoryEntity({ id: 1, name: dto.name, userId: dto.userId });
        service.createInventory.mockResolvedValue(saved);

        const result = await controller.create(admin, dto);

        expect(service.createInventory).toHaveBeenCalledWith(dto, admin);
        expect(result).toStrictEqual(saved);
    });

    it('findAll() scopes to the caller company', async () => {
        const list = [makeInventoryEntity({ id: 1 })];
        service.findAllInventory.mockResolvedValue(list);

        const result = await controller.findAll(admin);

        expect(service.findAllInventory).toHaveBeenCalledWith(4);
        expect(result).toStrictEqual(list);
    });

    it('findAll() passes "all" for a superadmin', async () => {
        service.findAllInventory.mockResolvedValue([]);
        await controller.findAll({ ...admin, role: Role.Superadmin, companyId: null });
        expect(service.findAllInventory).toHaveBeenCalledWith('all');
    });

    it('findAll() passes null for a caller without a company', async () => {
        service.findAllInventory.mockResolvedValue([]);
        await controller.findAll({ ...admin, companyId: null });
        expect(service.findAllInventory).toHaveBeenCalledWith(null);
    });

    it('findOne() call service.getInventoryWithHistory', async () => {
        const item = makeInventoryEntity({ id: 42 });
        service.getInventoryWithHistory.mockResolvedValue(item);

        const result = await controller.findOne(42);

        expect(service.getInventoryWithHistory).toHaveBeenCalledWith(42);
        expect(result).toStrictEqual(item);
    });

    it('update() call service.updateInventoryWithHistory', async () => {
        const dto = makeUpdateDto({ userId: 99 });
        const updated = makeInventoryEntity({ id: 7, userId: 99 });
        service.updateInventoryWithHistory.mockResolvedValue(updated);

        const result = await controller.update(7, dto);

        expect(service.updateInventoryWithHistory).toHaveBeenCalledWith(7, dto);
        expect(result).toStrictEqual(updated);
    });

    it('create() error bad ', async () => {
        service.createInventory.mockRejectedValue(new Error('boom'));
        await expect(controller.create(admin, makeCreateDto({ name: 'Bad', userId: 1 }))).rejects.toThrow('boom');
    });

    it('declares access on every route', () => {
        const reflector = new Reflector();
        const spec = (name: keyof InventoryController) =>
            reflector.get(ACCESS_KEY, InventoryController.prototype[name] as never);
        expect(spec('create')).toMatchObject({ resource: 'inventory', action: 'create', source: 'body' });
        expect(spec('findOne')).toMatchObject({ resource: 'inventory', action: 'read' });
        expect(spec('update')).toMatchObject({ resource: 'inventory', action: 'write' });
        expect(reflector.get(TENANT_LIST_KEY, InventoryController.prototype.findAll)).toBe(true);
    });
});
