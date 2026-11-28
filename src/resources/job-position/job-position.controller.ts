import { Controller, Get, Post, Body } from '@nestjs/common';
import { JobPositionService } from './job-position.service';
import { CreateJobPositionDto } from './dto/create-job-position.dto';
import { JobPosition } from './entities/job-position.entity';
import { Access, TenantList } from '../../common/access/access.decorators';
import { CurrentCaller } from '../../common/access/caller.decorator';
import { Caller } from '../../common/access/access.types';
import { isSuperadmin } from '../../common/access/tenant.util';
import { sanitizeJobPositionCreate } from './job-position-write.sanitizer';

// This controller has no by-id routes (no GET/PATCH/DELETE :id); only list and create.
@Controller('job-position')
export class JobPositionController {
    constructor (private readonly jobPositionService: JobPositionService) {}

    @Post()
    @Access('jobPosition', 'create', { source: 'body' })
    create (@CurrentCaller() caller: Caller, @Body() createJobPositionDto: CreateJobPositionDto): Promise<JobPosition> {
        return this.jobPositionService.create(sanitizeJobPositionCreate(createJobPositionDto, caller));
    }

    @Get()
    @TenantList()
    findAll (@CurrentCaller() caller: Caller): Promise<JobPosition[]> {
        return this.jobPositionService.findAllForCompany(isSuperadmin(caller) ? 'all' : caller.companyId);
    }
}
