import { Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
import { Access } from '../../common/access/access.decorators';
import { AuditLogService, IProjectActivityEntry } from './audit-log.service';
import { ProjectActivityQueryDto } from './dto/project-activity-query.dto';

@Controller('task-project')
export class ProjectActivityController {
    constructor (private readonly auditLogService: AuditLogService) {}

    @Get(':id([0-9]+)/activity')
    @Access('projectActivity', 'read')
    findActivity (
        @Param('id', ParseIntPipe) id: number,
        @Query() query: ProjectActivityQueryDto,
    ): Promise<IProjectActivityEntry[]> {
        return this.auditLogService.findProjectActivity(id, { since: query.since, taskId: query.taskId });
    }
}
