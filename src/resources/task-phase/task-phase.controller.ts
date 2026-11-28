import { Controller, Get, Post, Body, Patch, Param, ParseIntPipe, Delete } from '@nestjs/common';
import { TaskPhaseService } from './task-phase.service';
import { CreateTaskPhaseDto } from './dto/create-task-phase.dto';
import { TaskPhase } from './entities/task-phase.entity';
import { UpdateTaskPhaseDto } from './dto/update-task-phase.dto';
import { DeleteResult } from 'typeorm';
import { Access, TenantList } from '../../common/access/access.decorators';
import { CurrentCaller } from '../../common/access/caller.decorator';
import { Caller } from '../../common/access/access.types';

@Controller('task-phase')
export class TaskPhaseController {
    constructor (private readonly taskPhaseService: TaskPhaseService) {}

    @Post()
    @Access('taskPhase', 'create', { source: 'body' })
    create (@CurrentCaller() caller: Caller, @Body() createTaskPhaseDto: CreateTaskPhaseDto): Promise<TaskPhase> {
        return this.taskPhaseService.create(createTaskPhaseDto, caller);
    }

    @Get()
    @TenantList()
    findAll (@CurrentCaller() caller: Caller): Promise<TaskPhase[]> {
        return this.taskPhaseService.findAll(caller);
    }

    @Patch(':id')
    @Access('taskPhase', 'write')
    update (
        @CurrentCaller() caller: Caller,
        @Param('id', ParseIntPipe) id: number,
        @Body() updateTaskPhaseDto: UpdateTaskPhaseDto,
    ): Promise<TaskPhase> {
        return this.taskPhaseService.updatePhase(id, updateTaskPhaseDto, caller);
    }

    @Delete(':id')
    @Access('taskPhase', 'delete')
    remove (@Param('id', ParseIntPipe) id: number): Promise<DeleteResult> {
        return this.taskPhaseService.delete(id);
    }
}
