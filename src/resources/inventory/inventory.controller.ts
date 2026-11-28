import {
    Body,
    Controller,
    Get,
    Param,
    ParseIntPipe,
    Patch,
    Post,
} from '@nestjs/common';
import { InventoryService } from './inventory.service';
import { Inventory } from './entities/inventory.entity';
import { CreateInventoryDto } from './dto/create-inventory.dto';
import { UpdateInventoryDto } from './dto/update-inventory.dto';
import { Roles } from '../../common/guards/roles/roles.decorator';
import { Role } from '@tslen-workhub/shared';
import { Access, TenantList } from '../../common/access/access.decorators';
import { CurrentCaller } from '../../common/access/caller.decorator';
import { Caller } from '../../common/access/access.types';
import { isSuperadmin } from '../../common/access/tenant.util';

// Inventory is a company asset registry managed by staff. The old
// PermissionGuard (registered globally as an APP_GUARD in events-by-user.module
// AND re-applied here via @UseGuards) defaults to ALLOW when a route carries no
// @Permissions decorator, so these routes had no authorization at all (any
// authenticated user could read/create/update any asset — IDOR). Flipping that
// shared guard to fail-closed would 403 every undecorated route app-wide, so
// gate this controller to staff via the global RolesGuard instead.
@Roles(Role.Admin, Role.Manager)
@Controller('inventory')
export class InventoryController {
    constructor (private readonly inventoryService: InventoryService) {}

    @Post('/create')
    @Access('inventory', 'create', { source: 'body' })
    create (@CurrentCaller() caller: Caller, @Body() dto: CreateInventoryDto): Promise<Inventory> {
        return this.inventoryService.createInventory(dto, caller);
    }

    @Get()
    @TenantList()
    findAll (@CurrentCaller() caller: Caller): Promise<Inventory[]> {
        return this.inventoryService.findAllInventory(isSuperadmin(caller) ? 'all' : caller.companyId);
    }

    @Get(':id([0-9]+)')
    @Access('inventory', 'read')
    findOne (@Param('id', ParseIntPipe) id: number) {
        return this.inventoryService.getInventoryWithHistory(id);
    }

    @Patch(':id')
    @Access('inventory', 'write')
    update (@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateInventoryDto): Promise<Inventory> {
        return this.inventoryService.updateInventoryWithHistory(id, dto);
    }
}
