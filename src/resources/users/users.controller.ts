import {
    BadRequestException,
    Body,
    Controller,
    ForbiddenException,
    Get,
    MaxFileSizeValidator,
    Param,
    ParseFilePipe,
    ParseIntPipe,
    Patch,
    Post,
    Query,
    UnauthorizedException,
    UploadedFile,
    UseInterceptors
} from '@nestjs/common';
import { UsersService } from './users.service';
import { Users } from './entities/users.entity';
import { User } from './decorators/user.decorator';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { DatesRangeDto } from '../../common/dto/dates-range.dto';
import { OptionalDatesRangeDto } from '../../common/dto/optional-dates-range.dto';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { Request } from 'express';
import { FileExtensionValidatorPipe } from './pipes/file-extension-validator.pipe';
import { SkipAuth } from '../auth/decorators/public.guard';
import { generateAvatarFilename } from './utils/generate-avatar-filename';
import { checkUserUpdatePolicy, PolicyUser } from './utils/user-update-policy.util';
import { Role } from '@tslen-workhub/shared';
import { Access, TenantList } from '../../common/access/access.decorators';
import { CurrentCaller } from '../../common/access/caller.decorator';
import { Caller } from '../../common/access/access.types';

@Controller('users')
export class UsersController {
    constructor (private readonly usersService: UsersService) {}

    @Post()
    @Access('user', 'create')
    async create (@User() caller: Users, @Body() createUserDto: CreateUserDto): Promise<Users> {
        const callerRow = await this.findCallerRow(caller);
        if (!callerRow || !STAFF_ROLES.has(callerRow.role)) {
            throw new ForbiddenException('not allowed to create users');
        }
        if (createUserDto.role === Role.Superadmin) {
            throw new ForbiddenException('superadmin cannot be granted');
        }
        if (createUserDto.role === Role.Admin && callerRow.role !== Role.Admin) {
            throw new ForbiddenException('only an admin can grant the admin role');
        }
        await this.usersService.assertRelationsInCompany(callerRow.companyId, createUserDto as unknown as Record<string, unknown>, null);
        return this.usersService.create({ ...stripServerOwnedFields(createUserDto), companyId: callerRow.companyId });
    }
    @Get()
    @TenantList()
    findAll (@CurrentCaller() caller: Caller): Promise<Users[]> {
        return this.usersService.findAll(asUser(caller));
    }
    @Get(':id([0-9]+)')
    @Access('user', 'read')
    findOne (@User() user: Users, @Param('id', ParseIntPipe) id: number, @Query() dateRange?: OptionalDatesRangeDto): Promise<Users> {
        return this.usersService.findOneById(id, user, dateRange);
    }
    @Patch(':id')
    @Access('user', 'write')
    async update (
      @User() caller: Users,
      @Param('id', ParseIntPipe) id: number,
      @Body() updateUserDto: UpdateUserDto
    ): Promise<Users> {
        const update = await this.authorizeUpdate(caller, id, updateUserDto as Record<string, unknown>);
        return this.usersService.update(id, update as UpdateUserDto);
    }
    @Get('/lookup')
    @TenantList()
    async getLookupList (@CurrentCaller() caller: Caller): Promise<Pick<Users, 'id' | 'firstName' | 'lastName' | 'avatar'>[]> {
        return await this.usersService.findLookupList(asUser(caller));
    }
    @Get('/birthday-anniversary')
    @TenantList()
    async getBirthdayAnniversary (@CurrentCaller() caller: Caller): Promise<Users> {
        return await this.usersService.getBirthdayAnniversary(asUser(caller));
    }
    @Get('/get-with-relations-by-date-range')
    @TenantList()
    async readAllFromByDateRange (@CurrentCaller() caller: Caller, @Query() params: DatesRangeDto): Promise<Users[]> {
        return await this.usersService.getUsersWithRelationsByDateRange(asUser(caller), params);
    }
    @Post('/profile-avatar/:userId')
    @Access('user', 'write', { key: 'userId' })
    @UseInterceptors(FileInterceptor('file', {
        storage: diskStorage({
            destination: './upload/users/profile-avatar',
            filename: (req: Request, file: Express.Multer.File, cb) => {
                cb(null, generateAvatarFilename(req.params.userId, file.originalname));
            }
        })
    }))
    async uploadFile (@User() user: Users,
                      @UploadedFile(
                          new ParseFilePipe({ validators: [new MaxFileSizeValidator({ maxSize: 2 * 1024 * 1024 })] }), // 2MB
                          new FileExtensionValidatorPipe()
                      ) file: Express.Multer.File,
                      @Param('userId', ParseIntPipe) userId: number): Promise<Users> {
        await this.authorizeUpdate(user, userId, { avatar: '' });
        const avatarPath = await this.usersService.uploadFile(file);
        return this.usersService.update(userId, { avatar: avatarPath });
    }
    @SkipAuth()
    @Post('signup')
    async createFromSingUp (@Body() createUserDto: CreateUserDto): Promise<Users> {
        // Signup is public: it may only create the founder of a company that
        // was just created and has no users yet - never join an existing one.
        if (createUserDto.companyId == null) {
            throw new BadRequestException('companyId is required');
        }
        const existingMember = await this.usersService.findOneByCondition({ where: { companyId: createUserDto.companyId } });
        if (existingMember) {
            throw new ForbiddenException('this company already has users');
        }
        return this.usersService.create({
            ...stripServerOwnedFields(createUserDto),
            role: Role.Manager,
            isActive: 1,
        });
    }

    /**
     * Loads caller and target fresh from the DB (never trusting the JWT's
     * snapshot) and applies the update policy. An unknown target gets the same
     * 403 as a forbidden one, so ids in other companies can't be enumerated.
     */
    private async authorizeUpdate (caller: Users, id: number, update: Record<string, unknown>): Promise<Record<string, unknown>> {
        const [callerRow, targetRow] = await Promise.all([
            this.findCallerRow(caller),
            this.usersService.findPolicyUserById(id),
        ]);
        if (!targetRow) {
            throw new ForbiddenException('not allowed to edit this user');
        }
        const decision = checkUserUpdatePolicy(callerRow, targetRow, update);
        if ('reason' in decision) {
            throw new ForbiddenException(decision.reason);
        }
        await this.usersService.assertRelationsInCompany(targetRow.companyId ?? null, decision.update, id);
        return decision.update;
    }

    /** The caller's current DB row; 401 if the request carries no usable user. */
    private async findCallerRow (caller: Users | undefined): Promise<PolicyUser> {
        // Guard against an undefined id: findOne({ where: { id: undefined } })
        // drops the condition and would match an arbitrary row.
        if (!Number.isInteger(caller?.id)) {
            throw new UnauthorizedException();
        }
        const callerRow = await this.usersService.findPolicyUserById(caller.id);
        if (!callerRow) {
            throw new UnauthorizedException();
        }
        return callerRow;
    }
}

const STAFF_ROLES = new Set<Role>([Role.Admin, Role.Manager]);

/**
 * The list queries only read id, role and companyId; handing them the fresh
 * Caller (not the JWT snapshot) keeps a moved or demoted user's lists current.
 */
function asUser (caller: Caller): Users {
    return caller as unknown as Users;
}
const SERVER_OWNED_FIELDS = ['id', 'tokenActivation', 'tokenReset', 'loginCount', 'lastLogin', 'createdAt'] as const;

function stripServerOwnedFields (dto: CreateUserDto): CreateUserDto {
    const copy = { ...dto } as Record<string, unknown>;
    for (const field of SERVER_OWNED_FIELDS) {
        delete copy[field];
    }
    return copy as unknown as CreateUserDto;
}
