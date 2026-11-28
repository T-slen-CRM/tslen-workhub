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

@Controller('users')
export class UsersController {
    constructor (private readonly usersService: UsersService) {}

    @Post()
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
        return this.usersService.create({ ...stripServerOwnedFields(createUserDto), companyId: callerRow.companyId });
    }
    @Get()
    findAll (@User() user: Users): Promise<Users[]> {
        return this.usersService.findAll(user);
    }
    @Get(':id([0-9]+)')
    findOne (@User() user: Users, @Param('id', ParseIntPipe) id: number, @Query() dateRange?: OptionalDatesRangeDto): Promise<Users> {
        return this.usersService.findOneById(id, user, dateRange);
    }
    @Patch(':id')
    async update (
      @User() caller: Users,
      @Param('id', ParseIntPipe) id: number,
      @Body() updateUserDto: UpdateUserDto
    ): Promise<Users> {
        const update = await this.authorizeUpdate(caller, id, updateUserDto as Record<string, unknown>);
        return this.usersService.update(id, update as UpdateUserDto);
    }
    @Get('/lookup')
    async getLookupList (@User() user: Users): Promise<Pick<Users, 'id' | 'firstName' | 'lastName' | 'avatar'>[]> {
        return await this.usersService.findLookupList(user);
    }
    @Get('/birthday-anniversary')
    async getBirthdayAnniversary (@User() user: Users): Promise<Users> {
        return await this.usersService.getBirthdayAnniversary(user);
    }
    @Get('/get-with-relations-by-date-range')
    async readAllFromByDateRange (@User() user: Users, @Query() params: DatesRangeDto): Promise<Users[]> {
        return await this.usersService.getUsersWithRelationsByDateRange(user, params);
    }
    @Post('/profile-avatar/:userId')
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
const SERVER_OWNED_FIELDS = ['id', 'tokenActivation', 'tokenReset', 'loginCount', 'lastLogin', 'createdAt'] as const;

function stripServerOwnedFields (dto: CreateUserDto): CreateUserDto {
    const copy = { ...dto } as Record<string, unknown>;
    for (const field of SERVER_OWNED_FIELDS) {
        delete copy[field];
    }
    return copy as unknown as CreateUserDto;
}
