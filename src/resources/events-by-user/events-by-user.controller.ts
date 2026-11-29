import { Controller, Post, Body, Patch, Param, Delete, ParseIntPipe, Get, Query } from '@nestjs/common';
import { EventsByUserService } from './events-by-user.service';
import { CreateEventsByUserDto } from './dto/create-events-by-user.dto';
import { UpdateEventsByUserDto } from './dto/update-events-by-user.dto';
import { DeleteResult } from 'typeorm';
import { EventsByUser } from './entities/events-by-user.entity';
import { User } from '../users/decorators/user.decorator';
import { Users } from '../users/entities/users.entity';
import { DatesRangeDto } from '../../common/dto/dates-range.dto';
import { Access, TenantList } from '../../common/access/access.decorators';
import { CurrentCaller } from '../../common/access/caller.decorator';
import { Caller } from '../../common/access/access.types';
import { isEventStaff, sanitizeEventCreate, sanitizeEventUpdate } from './utils/event-fields.util';
import { SkipAuth } from '../auth/decorators/public.guard';

@Controller('events-by-user')
export class EventsByUserController {
    constructor (private readonly eventsByUserService: EventsByUserService) {}

    @Post()
    @Access('event', 'create')
    async create (
      @Body() createEventsByUserDto: CreateEventsByUserDto,
      @User() user: Users,
      @CurrentCaller() caller: Caller
    ): Promise<EventsByUser>{
        return this.eventsByUserService.create(sanitizeEventCreate(createEventsByUserDto, caller.role), user);
    }

    @Patch(':id')
    @Access('event', 'write')
    async update (
      @Param('id', ParseIntPipe) id: number,
      @Body() updateEventsByUserDto: UpdateEventsByUserDto,
      @CurrentCaller() caller: Caller
    ): Promise<EventsByUser> {
        return await this.eventsByUserService.update(
            +id,
            sanitizeEventUpdate(updateEventsByUserDto, caller.role),
            { byStaff: isEventStaff(caller.role) },
        );
    }

    @Delete(':id')
    @Access('event', 'delete')
    async delete (@Param('id', ParseIntPipe) id: number): Promise<DeleteResult> {
        return await this.eventsByUserService.delete(+id);
    }

  @Get('/events-by-month')
  @TenantList()
    async getEventsByMonth (@CurrentCaller() caller: Caller, @Query() params: DatesRangeDto): Promise<EventsByUser[]> {
        return await this.eventsByUserService.getEventsByMonth(caller as unknown as Users, params);
    }
  @Get('/absent-today')
  @TenantList()
  async getAbsentToday (@CurrentCaller() caller: Caller): Promise<EventsByUser[]> {
      return await this.eventsByUserService.getAbsentToday(caller as unknown as Users);
  }
  @Get('/pending')
  @TenantList()
  async getPending (@CurrentCaller() caller: Caller): Promise<EventsByUser[]> {
      return await this.eventsByUserService.getPending(caller as unknown as Users);
  }
  @SkipAuth()
  @Get('/approve/:token')
  async approveEvent (@Param('token') token: string): Promise<{status: string}> {
      return await this.eventsByUserService.approveDisapproveEvent(token, 1);
  }
  @SkipAuth()
  @Get('/disapprove/:token')
  async disapproveEvent (@Param('token') token: string): Promise<{status: string}> {
      return await this.eventsByUserService.approveDisapproveEvent(token, -1);
  }
}
