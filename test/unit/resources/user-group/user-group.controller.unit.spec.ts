import { TestBed } from '@automock/jest';
import { Role } from '@tslen-workhub/shared';
import { UserGroupController } from '../../../../src/resources/user-group/user-group.controller';
import { UserGroupService } from '../../../../src/resources/user-group/user-group.service';
import { UserGroupRepository } from '../../../../src/resources/user-group/user-group.repository';
import { UserGroup } from '../../../../src/resources/user-group/entities/user-group.entity';
import { CreateUserGroupDto } from '../../../../src/resources/user-group/dto/create-user-group.dto';
import { Caller } from '../../../../src/common/access/access.types';
import { ACCESS_KEY, TENANT_LIST_KEY } from '../../../../src/common/access/access.decorators';

const caller: Caller = { id: 1, role: Role.Manager, companyId: 4, email: 'm@example.com' };

describe('UserGroupController', () => {
    let controller: UserGroupController;
    let service: jest.Mocked<UserGroupService>;
    let repository: jest.Mocked<UserGroupRepository>;

    beforeEach(() => {
        const { unit, unitRef } = TestBed.create(UserGroupController).compile();
        controller = unit;
        service = unitRef.get(UserGroupService);
        repository = unitRef.get(UserGroupRepository);
    });

    it('create: Company comes from the caller, nested relations are dropped', async () => {
        service.create.mockResolvedValue({ id: 1 } as UserGroup);
        await controller.create({
            name: 'Devs', permissions: 'manager', companyId: 99, id: 5,
            userRelationToGroups: [{ userId: 77 }], company: { id: 99 },
        } as unknown as CreateUserGroupDto, caller);
        expect(service.create).toHaveBeenCalledWith({ name: 'Devs', permissions: 'manager', companyId: 4 });
    });

    it('findAll: only the caller\'s Company', async () => {
        repository.findAllForCompany.mockResolvedValue([]);
        await controller.findAll(caller);
        expect(repository.findAllForCompany).toHaveBeenCalledWith(4);
    });

    it('declarations', () => {
        expect(Reflect.getMetadata(ACCESS_KEY, UserGroupController.prototype.create)).toMatchObject({ resource: 'userGroup', action: 'create' });
        expect(Reflect.getMetadata(TENANT_LIST_KEY, UserGroupController.prototype.findAll)).toBe(true);
    });
});
