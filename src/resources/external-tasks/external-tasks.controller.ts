import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ExternalTask, ExternalTasksService } from './external-tasks.service';
import { CreateExternalTaskDto } from './dto/create-external-task.dto';
import { ListExternalTasksQueryDto } from './dto/list-external-tasks-query.dto';
import { User } from '../users/decorators/user.decorator';
import { Users } from '../users/entities/users.entity';
import { ApiTokenGuard } from '../api-tokens/guards/api-token.guard';
import { SkipAuth } from '../auth/decorators/public.guard';

@Controller('external/tasks')
@UseGuards(ApiTokenGuard)
@SkipAuth()
export class ExternalTasksController {
    constructor (private readonly externalTasksService: ExternalTasksService) {}

    @Get()
    findAll (@Query() query: ListExternalTasksQueryDto, @User() user: Users): Promise<ExternalTask[]> {
        return this.externalTasksService.list(query, user);
    }

    /** `ref` is a task id or a Task key (`WEB-42`, an old key of a moved task too). */
    @Get(':ref')
    findOne (@Param('ref') ref: string, @User() user: Users): Promise<ExternalTask> {
        return this.externalTasksService.findOne(ref, user);
    }

    @Post()
    create (
        @Body() createExternalTaskDto: CreateExternalTaskDto,
        @User() user: Users,
    ): Promise<ExternalTask> {
        return this.externalTasksService.create(createExternalTaskDto, user);
    }
}
