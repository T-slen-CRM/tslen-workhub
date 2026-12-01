import { Controller, Get, Post, Body, Patch, Param, Delete, ParseIntPipe } from '@nestjs/common';
import { TaskProjectService } from './task-project.service';
import { CreateTaskProjectDto } from './dto/create-task-project.dto';
import { UpdateTaskProjectDto } from './dto/update-task-project.dto';
import { TaskProject } from './entities/task-project.entity';
import { DeleteResult } from 'typeorm';
import { Access, TenantList } from '../../common/access/access.decorators';
import { AccessOwner, CurrentCaller } from '../../common/access/caller.decorator';
import { Caller } from '../../common/access/access.types';
import { effectiveCaller } from '../../common/access/tenant.util';
import { effectiveProjectLevel, ProjectAccessInfo } from './project-access';

@Controller('task-project')
export class TaskProjectController {
    constructor (private readonly taskProjectService: TaskProjectService) {}

    @Post()
    @Access('taskProject', 'create', { source: 'body' })
    create (@CurrentCaller() caller: Caller, @Body() createTaskProjectDto: CreateTaskProjectDto): Promise<TaskProject> {
        return this.taskProjectService.create(createTaskProjectDto, caller);
    }

    @Get()
    @TenantList()
    findAll (@CurrentCaller() caller: Caller): Promise<TaskProject[]> {
        return this.taskProjectService.findAll(caller);
    }

    @Get(':id([0-9]+)')
    @Access('taskProject', 'read')
    findOne (@CurrentCaller() caller: Caller, @Param('id', ParseIntPipe) id: number): Promise<TaskProject> {
        return this.taskProjectService.findOneById(id, caller);
    }

    @Patch(':id')
    @Access('taskProject', 'write')
    update (
        @CurrentCaller() caller: Caller,
        @AccessOwner() owner: ProjectAccessInfo,
        @Param('id', ParseIntPipe) id: number,
        @Body() updateTaskProjectDto: UpdateTaskProjectDto,
    ): Promise<TaskProject> {
        // A superadmin acts as the admin of the project's company.
        const asCaller = owner ? effectiveCaller(caller, owner) ?? caller : caller;
        const level = owner ? effectiveProjectLevel(asCaller, owner) : null;
        return this.taskProjectService.update(id, updateTaskProjectDto, level, asCaller);
    }

    @Delete(':id')
    @Access('taskProject', 'delete')
    remove (@Param('id', ParseIntPipe) id: number): Promise<DeleteResult> {
        return this.taskProjectService.delete(id);
    }
}
