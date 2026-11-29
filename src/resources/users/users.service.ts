import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Users } from './entities/users.entity';
import * as bcrypt from 'bcrypt';
import { UsersRepository } from './users.repository';
import { BaseAbstractService } from '../../common/services/base/base.abstract.service';
import { BaseInterfaceService } from '../../common/services/base/base.interface.service';
import { DatesRangeDto } from '../../common/dto/dates-range.dto';
import { OptionalDatesRangeDto } from '../../common/dto/optional-dates-range.dto';
import { ConfigService } from '@nestjs/config';
import { Role } from '@tslen-workhub/shared';
import { UploadAbstractService } from '../../common/services/upload/upload.abstract.service';
import { ErrorExceptionMethod, ErrorService } from '../../common/services/error/error.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { PolicyUser } from './utils/user-update-policy.util';
import { UserAccessNotifier } from '../../common/access/user-access-notifier.service';
import { CompanyScopedTable, UserOwnedTable, collectOwnedRowIds, collectUserRelationRefs } from './utils/user-relation-refs.util';

@Injectable()
export class UsersService extends BaseAbstractService<Users> implements BaseInterfaceService{
    constructor (
    protected readonly repository: UsersRepository,
    private readonly configService: ConfigService,
    private readonly uploadService: UploadAbstractService,
    protected readonly errorService: ErrorService,
    private readonly userAccessNotifier: UserAccessNotifier,
    ) {
        super(repository, errorService);
        this.currentRepository = repository;
    }
    /**
     * Raw lookup of the fields the PATCH /users/:id permission policy needs,
     * deliberately not company-scoped (the policy itself does the scoping)
     * and read fresh from the DB rather than trusting the JWT's snapshot.
     */
    async findPolicyUserById (id: number): Promise<(PolicyUser & Partial<Pick<Users, 'isActive' | 'lastDayInCompany'>>) | null> {
        if (!Number.isInteger(id)) {
            return null;
        }
        const row = await this.currentRepository.findOneByCondition({
            where: { id },
            select: ['id', 'role', 'companyId', 'email', 'isActive', 'lastDayInCompany'],
        });
        return row ?? null;
    }
    /**
     * Every chief, mentor, group, job position and project a user body points
     * at must belong to `companyId` (the user's own Company). A foreign id and
     * an unknown id get the same 400, so other Companies' ids can't be probed.
     * Cascaded rows sent with an id must already belong to `targetUserId`
     * (null on create, where no row can be the user's yet).
     */
    async assertRelationsInCompany (companyId: number | null, body: Record<string, unknown>, targetUserId: number | null): Promise<void> {
        await this.assertOwnedRows(body, targetUserId);
        const refs = collectUserRelationRefs(body);
        const checks: [CompanyScopedTable, number[]][] = [
            ['users', refs.users],
            ['jobPosition', refs.jobPositions],
            ['usersGroup', refs.groups],
            ['taskProject', refs.projects],
        ];
        const pending = checks.filter(([, ids]) => ids.length > 0);
        if (pending.length === 0) {
            return;
        }
        if (companyId === null || pending.some(([, ids]) => ids.some((id) => !Number.isInteger(id)))) {
            throw new BadRequestException('invalid relation');
        }
        for (const [table, ids] of pending) {
            if (await this.currentRepository.countInCompany(table, ids, companyId) !== ids.length) {
                throw new BadRequestException('invalid relation');
            }
        }
    }
    private async assertOwnedRows (body: Record<string, unknown>, targetUserId: number | null): Promise<void> {
        const pending = Object.entries(collectOwnedRowIds(body)).filter(([, ids]) => ids.length > 0);
        if (pending.length === 0) {
            return;
        }
        if (targetUserId === null || pending.some(([, ids]) => ids.some((id) => !Number.isInteger(id)))) {
            throw new BadRequestException('invalid relation');
        }
        for (const [table, ids] of pending) {
            if (await this.currentRepository.countOwnedByUser(table as UserOwnedTable, ids, targetUserId) !== ids.length) {
                throw new BadRequestException('invalid relation');
            }
        }
    }
    async hashValue (value: string): Promise<string> {
        const salt = bcrypt.genSaltSync();
        return bcrypt.hash(value, salt);
    }
    async compareHashedValues (value: string, hashedValue: string): Promise<boolean> {
        return bcrypt.compare(value, hashedValue);
    }
    public async getBirthdayAnniversary (user: Users): Promise<Users> {
        try {
            return await this.currentRepository.getBirthdayAnniversary(user);
        } catch (err) {
            const errorMessage = `getBirthdayAnniversary: ${user.id}, class: ${this.constructor.name}. Message: ${err.message}`;
            const throwError = { method: ErrorExceptionMethod.NotFound, message: `Cannot get birthday anniversary for user: ${user.id}` };
            await this.errorService.aggregateError(errorMessage, errorMessage, throwError);
        }
    }
    async findOneById (id: number, user: Users, dateRange?: OptionalDatesRangeDto): Promise<Users> {
        try {
            return await this.currentRepository.getOneWithRelations(id, user, dateRange);
        } catch (err) {
            const errorMessage = `findOneById: ${id}, class: ${this.constructor.name}. Message: ${err.message}`;
            const throwError = { method: ErrorExceptionMethod.NotFound, message: `Cannot find the entity for ${id}` };
            await this.errorService.aggregateError(errorMessage, errorMessage, throwError);
        }
    }
    public async getUsersWithRelationsByDateRange (user: Users, dateParams: DatesRangeDto): Promise<Users[]> {
        try {
            return await this.currentRepository.getUsersWithRelationsByDateRange(user, dateParams);
        } catch (err) {
            const errorMessage = `getUsersWithRelationsByDateRange: ${user.id}, class: ${this.constructor.name}. Message: ${err.message}`;
            const throwError = { method: ErrorExceptionMethod.NotFound, message: `Cannot get users with relations by date range for user: ${user.id}` };
            await this.errorService.aggregateError(errorMessage, errorMessage, throwError);
        }
    }
    public async findLookupList (user: Users): Promise<Pick<Users, 'id' | 'firstName' | 'lastName' | 'avatar'>[]> {
        try {
            return await this.currentRepository.getLookupList(user);
        } catch (err) {
            const errorMessage = `findLookupList: ${user.id}, class: ${this.constructor.name}. Message: ${err.message}`;
            const throwError = { method: ErrorExceptionMethod.NotFound, message: `Cannot get user lookup list for company: ${user.companyId}` };
            await this.errorService.aggregateError(errorMessage, errorMessage, throwError);
        }
    }
    public getProfileAvatar (user: Users, fileName: string): {file: string, settings: { root: string }} {
        const userId = user.id;
        const fileUserId = +(fileName.split('_')[0]);
        if (!fileUserId || userId !== fileUserId) {
            throw new NotFoundException(`File ${fileName} not found`);
        } else {
            return { file: fileName, settings: { root: this.configService.get('MULTER_DEST') + this.configService.get('PROFILE_AVATAR_DIR') } }
        }
    }
    public getProfileAvatarPath (fileName: string): string {
        return this.configService.get('BACKEND_DOMAIN') + '/api/v' + this.configService.get('API_VERSION') + this.configService.get('PROFILE_AVATAR_DIR') + '/' + fileName;
    }
    public validateUserIdByRole (userId: number, user: Pick<Users, 'id' | 'role'>): void {
        if (user.role === Role.User && user.id !== userId) {
            throw new NotFoundException(`User ${userId} not found`);
        }
    }
    public async uploadFile (file: Express.Multer.File): Promise<string> {
        try {
            const imageUrl: string[] = await this.uploadService.uploadImage(file, 'profile/');
            return imageUrl[0];
        } catch (e) {
            const errorMessage = `uploadFileToCDN: ${file.originalname}, class: ${this.constructor.name}. Message: ${e.message}`;
            const throwError = { method: ErrorExceptionMethod.NotFound, message: `Cannot upload file to CDN for: ${file.originalname}` };
            await this.errorService.aggregateError(errorMessage, errorMessage, throwError);
        }
    }
    async create (createUserDto: CreateUserDto): Promise<Users> {
        createUserDto.password = await this.hashValue(createUserDto.password);
        return this.currentRepository.createOneWithRelations(createUserDto);
    }
    async update (id: number, updateUserDto: UpdateUserDto): Promise<Users> {
        if (updateUserDto.password) {
            updateUserDto.password = await this.hashValue(updateUserDto.password);
        }
        const touchesAccess = ACCESS_FIELDS.some((field) => (updateUserDto as Record<string, unknown>)[field] !== undefined);
        const before = touchesAccess ? await this.findPolicyUserById(id) : null;
        // id last: the URL id must win over any id smuggled into the body.
        const updated = await this.currentRepository.updateOneWithRelations({ ...updateUserDto, id });
        if (before && accessChanged(before, updateUserDto as Record<string, unknown>)) {
            // Live sockets drop or re-scope this user (see TasksGateway.resyncUser).
            await this.userAccessNotifier.notify(id);
        }
        return updated;
    }
}

/** Fields whose change can widen or narrow what a user may see. */
const ACCESS_FIELDS = ['isActive', 'role', 'companyId', 'lastDayInCompany'] as const;

function accessChanged (before: Record<string, unknown>, update: Record<string, unknown>): boolean {
    return ACCESS_FIELDS.some((field) => {
        if (update[field] === undefined) {
            return false;
        }
        return normalize(update[field]) !== normalize(before[field]);
    });
}

function normalize (value: unknown): string {
    if (value === null || value === undefined || value === '') {
        return '';
    }
    if (value instanceof Date || (typeof value === 'string' && !Number.isNaN(Date.parse(value)) && /\d{4}-\d{2}-\d{2}/.test(value))) {
        return String(new Date(value as string).getTime());
    }
    return String(value);
}
