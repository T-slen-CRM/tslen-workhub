import { Body, Controller, Delete, Get, ParseIntPipe, Param, Post } from '@nestjs/common';
import { AuthOnly } from '../../common/access/access.decorators';
import { ApiTokensService } from './api-tokens.service';
import { CreateApiTokenDto } from './dto/create-api-token.dto';
import { User } from '../users/decorators/user.decorator';
import { Users } from '../users/entities/users.entity';

@Controller('api-tokens')
export class ApiTokensController {
    constructor (private readonly apiTokensService: ApiTokensService) {}

    @Post()
    // Owner-only: the service acts on the caller's own rows (404 otherwise).
    @AuthOnly()
    create (
        @Body() createApiTokenDto: CreateApiTokenDto,
        @User() user: Users,
    ) {
        return this.apiTokensService.createToken(user, createApiTokenDto.name);
    }

    @Get()
    // Owner-only: the service acts on the caller's own rows (404 otherwise).
    @AuthOnly()
    findAll (@User() user: Users) {
        return this.apiTokensService.findAllForUser(user.id);
    }

    @Delete(':id')
    // Owner-only: the service acts on the caller's own rows (404 otherwise).
    @AuthOnly()
    revoke (
        @Param('id', ParseIntPipe) id: number,
        @User() user: Users,
    ): Promise<void> {
        return this.apiTokensService.revoke(id, user.id);
    }
}
