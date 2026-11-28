import { Controller, Get, Query } from '@nestjs/common';
import { AuditLogService } from './audit-log.service';
import { AuditLog } from './entities/audit-log.entity';
import { Roles } from '../../common/guards/roles/roles.decorator';
import { Role } from '@tslen-workhub/shared';
import { TenantList } from '../../common/access/access.decorators';
import { CurrentCaller } from '../../common/access/caller.decorator';
import { Caller } from '../../common/access/access.types';
import { isSuperadmin } from '../../common/access/tenant.util';
import { ListAuditLogsQueryDto } from './dto/list-audit-logs-query.dto';

@Controller('audit-log')
export class AuditLogController {
    constructor (private readonly auditLogService: AuditLogService) {}

    @Roles(Role.Admin)
    @Get()
    @TenantList()
    findRecent (@CurrentCaller() caller: Caller, @Query() query: ListAuditLogsQueryDto): Promise<AuditLog[]> {
        return this.auditLogService.findRecent(
            { userIds: query.userIds, resourceTypes: query.resourceTypes },
            isSuperadmin(caller) ? 'all' : caller.companyId,
        );
    }
}
