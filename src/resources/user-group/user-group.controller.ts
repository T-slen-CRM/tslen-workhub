import { Controller, Get, Post, Body } from '@nestjs/common';
import { UserGroupService } from './user-group.service';
import { CreateUserGroupDto } from './dto/create-user-group.dto';
import { UserGroup } from './entities/user-group.entity';
import { UserGroupRepository } from './user-group.repository';
import { Access, TenantList } from '../../common/access/access.decorators';
import { CurrentCaller } from '../../common/access/caller.decorator';
import { Caller } from '../../common/access/access.types';

@Controller('groups')
export class UserGroupController {
    constructor (
        private readonly userGroupService: UserGroupService,
        private readonly userGroupRepository: UserGroupRepository,
    ) {}

    /** Only the group's own fields; its Company is always the caller's. */
    @Post()
    @Access('userGroup', 'create')
    create (@Body() createUserGroupDto: CreateUserGroupDto, @CurrentCaller() caller: Caller): Promise<UserGroup> {
        return this.userGroupService.create({
            name: createUserGroupDto.name,
            permissions: createUserGroupDto.permissions,
            companyId: caller.companyId,
        } as CreateUserGroupDto);
    }

    @Get()
    @TenantList()
    findAll (@CurrentCaller() caller: Caller): Promise<UserGroup[]> {
        return this.userGroupRepository.findAllForCompany(caller.companyId);
    }
}
