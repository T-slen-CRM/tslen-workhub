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
    create (@Body() dto: CreateInventoryDto): Promise<Inventory> {
        return this.inventoryService.createInventory(dto);
    }

  @Get()
  findAll (): Promise<Inventory[]> {
      return this.inventoryService.findAllInventory();
  }

  @Get(':id([0-9]+)')
  findOne (@Param('id', ParseIntPipe) id: number) {
      return this.inventoryService.getInventoryWithHistory(id);

  }
  @Patch(':id')
  update (@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateInventoryDto): Promise<Inventory> {
      return this.inventoryService.updateInventoryWithHistory(id, dto);
  }
}
