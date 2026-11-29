
import { UsersController } from '../../../../src/resources/users/users.controller';
import { TestBed } from '@automock/jest';
import { UsersService } from '../../../../src/resources/users/users.service';
import { Users } from '../../../../src/resources/users/entities/users.entity';
import { mockUser } from '../../../shared/users';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Role } from '@tslen-workhub/shared';

describe('UsersController', () => {
    let controller: UsersController;
    let userService: jest.Mocked<UsersService>;

    beforeAll(async () => {
        const { unit, unitRef } = TestBed.create(UsersController).compile();
        controller = unit;
        userService = unitRef.get(UsersService);
    });

    it('should be defined', () => {
        expect(controller).toBeDefined();
    });

    it ('should call userService.findAll', async () => {
        const mockResponse: Partial<Users>[] = [
            { id: 1, firstName: 'John', lastName: 'Doe', email: 'test' },
        ];

        jest.spyOn(userService, 'findAll').mockResolvedValue(mockResponse as Users[]);

        const result = await controller.findAll(mockUser as unknown as Users);
        expect(userService.findAll).toHaveBeenCalled();
        expect(result).toEqual(mockResponse);
    })

    it ('should call userService.findOneById', async () => {
        const mockResponse: Partial<Users> = { id: 1, firstName: 'John', lastName: 'Doe', email: 'test' };

        jest.spyOn(userService, 'findOneById').mockResolvedValue(mockResponse as Users);

        const result = await controller.findOne({} as Users, 1);
        expect(userService.findOneById).toHaveBeenCalled();
        expect(result).toEqual(mockResponse);
    })
    it('should call userService.create', async () => {
        const mockResponse: Partial<Users> = { id: 1, firstName: 'John', lastName: 'Doe', email: 'test' };

        jest.spyOn(userService, 'create').mockResolvedValue(mockResponse as Users);

        jest.spyOn(userService, 'findPolicyUserById').mockResolvedValue({ id: 1, role: Role.Admin, companyId: mockUser.companyId, email: 'a@x.com' });
        const result = await controller.create({ id: 1 } as Users, mockUser);
        expect(userService.create).toHaveBeenCalled();
        expect(result).toEqual(mockResponse);
    });
    it ('should call userService.update', async () => {
        const mockResponse: Partial<Users> = mockUser as unknown as Users;

        jest.spyOn(userService, 'update').mockResolvedValue(mockResponse as Users);

        jest.spyOn(userService, 'findPolicyUserById').mockResolvedValue({ id: 1, role: mockUser.role, companyId: mockUser.companyId, email: mockUser.email });
        const result = await controller.update({ id: 1 } as Users, 1, mockUser);
        expect(userService.update).toHaveBeenCalled();
        expect(result).toEqual(mockResponse);
    })
    it('should call userService.create', async () => {
        const mockResponse: Partial<Users> = { id: 1, firstName: 'John', lastName: 'Doe', email: 'test' };

        jest.spyOn(userService, 'create').mockResolvedValue(mockResponse as Users);

        jest.spyOn(userService, 'findPolicyUserById').mockResolvedValue({ id: 1, role: Role.Admin, companyId: mockUser.companyId, email: 'a@x.com' });
        const result = await controller.create({ id: 1 } as Users, mockUser);
        expect(userService.create).toHaveBeenCalled();
        expect(result).toEqual(mockResponse);
    });
    it ('should call userService.getBirthdayAnniversary', async () => {
        const mockResponse: Partial<Users> = mockUser as unknown as Users;

        jest.spyOn(userService, 'getBirthdayAnniversary').mockResolvedValue(mockResponse as Users);

        const result = await controller.getBirthdayAnniversary(mockUser as unknown as Users);
        expect(userService.getBirthdayAnniversary).toHaveBeenCalled();
        expect(result).toEqual(mockResponse);
    })
    it('should call userService.getUsersWithRelationsByDateRange', async () => {
        const mockResponse: Partial<Users>[] = [
            { id: 1, firstName: 'John', lastName: 'Doe', email: 'test' },
        ];

        jest.spyOn(userService, 'getUsersWithRelationsByDateRange').mockResolvedValue(mockResponse as Users[]);

        const result = await controller.readAllFromByDateRange(mockUser as unknown as Users, { startDate: new Date(), endDate: new Date() });
        expect(userService.getUsersWithRelationsByDateRange).toHaveBeenCalled();
        expect(result).toEqual(mockResponse);
    });
    it('should call userService.getProfileAvatar and userService.update', async () => {
        const mockResponse: Partial<Users> = mockUser as unknown as Users;
        const avatarPath = 'http://localhost:3000/api/v1/profile-avatar/1_1234567890_avatar.jpg';
        jest.spyOn(userService, 'getProfileAvatarPath').mockReturnValue(avatarPath);
        jest.spyOn(userService, 'update').mockResolvedValue(mockResponse as Users);
        jest.spyOn(userService, 'findPolicyUserById').mockResolvedValue({ id: 1, role: mockUser.role, companyId: mockUser.companyId, email: mockUser.email });
        const result = await controller.update({ id: 1 } as Users, 1, mockUser);
        expect(userService.update).toHaveBeenCalled();
        expect(result).toEqual(mockResponse);

    });
    it('should call userService.create', async () => {
        const mockResponse: Partial<Users> = { id: 1, firstName: 'John', lastName: 'Doe', email: 'test' };

        jest.spyOn(userService, 'create').mockResolvedValue(mockResponse as Users);

        jest.spyOn(userService, 'findOneByCondition').mockResolvedValue(null);
        const result = await controller.createFromSingUp(mockUser);
        expect(userService.create).toHaveBeenCalled();
        expect(result).toEqual(mockResponse);
    });
    it('should call userService.findLookupList', async () => {
        const mockResponse = [{ id: 1, firstName: 'John', lastName: 'Doe', avatar: '' }];

        jest.spyOn(userService, 'findLookupList').mockResolvedValue(mockResponse as unknown as Users[]);

        const result = await controller.getLookupList(mockUser as unknown as Users);
        expect(userService.findLookupList).toHaveBeenCalledWith(mockUser);
        expect(result).toEqual(mockResponse);
    });

    describe('update permission policy', () => {
        const self = { id: 1, role: Role.User, companyId: 10, email: 'me@x.com' };
        const colleague = { id: 2, role: Role.User, companyId: 10, email: 'other@x.com' };

        beforeEach(() => {
            jest.restoreAllMocks();
            (userService.update as jest.Mock).mockReset();
        });

        function rows (byId: Record<number, unknown>): void {
            jest.spyOn(userService, 'findPolicyUserById').mockImplementation(async (id: number) => (byId[id] ?? null) as never);
        }

        it('update rejects with ForbiddenException when the policy denies', async () => {
            rows({ 1: self, 2: colleague });
            await expect(controller.update({ id: 1 } as Users, 2, { firstName: 'x' })).rejects.toBeInstanceOf(ForbiddenException);
            expect(userService.update).not.toHaveBeenCalled();
        });

        it('update calls usersService.update when the policy allows', async () => {
            rows({ 1: self });
            jest.spyOn(userService, 'update').mockResolvedValue({ id: 1 } as Users);
            await controller.update({ id: 1 } as Users, 1, { firstName: 'x' });
            expect(userService.update).toHaveBeenCalledWith(1, { firstName: 'x' });
        });

        it("update uses the caller's current DB role, not the JWT role", async () => {
            rows({ 1: self, 2: colleague });
            const jwtCaller = { id: 1, role: Role.Admin, companyId: 10 } as Users;
            await expect(controller.update(jwtCaller, 2, { firstName: 'x' })).rejects.toBeInstanceOf(ForbiddenException);
            expect(userService.update).not.toHaveBeenCalled();
        });

        it('update throws the same ForbiddenException for an unknown target id', async () => {
            rows({ 1: self });
            await expect(controller.update({ id: 1 } as Users, 999, { firstName: 'x' })).rejects.toBeInstanceOf(ForbiddenException);
        });

        it('update passes the sanitized update (no body id, no nested relations) to the service', async () => {
            rows({ 1: self });
            jest.spyOn(userService, 'update').mockResolvedValue({ id: 1 } as Users);
            await controller.update({ id: 1 } as Users, 1, { id: 99, firstName: 'x', daysOff: { vacationDays: 999 } } as never);
            expect(userService.update).toHaveBeenCalledWith(1, { firstName: 'x' });
        });
    });

    describe('avatar upload permission policy', () => {
        const file = { originalname: 'a.png' } as Express.Multer.File;
        const foreignManager = { id: 6, role: Role.Manager, companyId: 20, email: 'm@y.com' };
        const member = { id: 5, role: Role.User, companyId: 10, email: 'u@x.com' };
        beforeEach(() => {
            jest.restoreAllMocks();
            jest.clearAllMocks();
        });

        it('rejects a cross-company avatar change before uploading', async () => {
            jest.spyOn(userService, 'findPolicyUserById').mockImplementation(async (id: number) => (id === 6 ? foreignManager : id === 5 ? member : null));
            const upload = jest.spyOn(userService, 'uploadFile').mockResolvedValue('url');
            await expect(controller.uploadFile({ id: 6 } as Users, file, 5)).rejects.toBeInstanceOf(ForbiddenException);
            expect(upload).not.toHaveBeenCalled();
        });

        it('allows a user to change their own avatar', async () => {
            jest.spyOn(userService, 'findPolicyUserById').mockResolvedValue(member);
            jest.spyOn(userService, 'uploadFile').mockResolvedValue('url');
            const update = jest.spyOn(userService, 'update').mockResolvedValue({ id: 5 } as Users);
            await controller.uploadFile({ id: 5 } as Users, file, 5);
            expect(update).toHaveBeenCalledWith(5, { avatar: 'url' });
        });
    });

    describe('signup', () => {
        beforeEach(() => {
            jest.restoreAllMocks();
            jest.clearAllMocks();
        });

        it('rejects signup without a companyId', async () => {
            await expect(controller.createFromSingUp({ ...mockUser, companyId: null })).rejects.toBeInstanceOf(BadRequestException);
        });

        it('rejects signup into a company that already has users', async () => {
            jest.spyOn(userService, 'findOneByCondition').mockResolvedValue({ id: 1 } as Users);
            const create = jest.spyOn(userService, 'create');
            await expect(controller.createFromSingUp({ ...mockUser, companyId: 10 })).rejects.toBeInstanceOf(ForbiddenException);
            expect(create).not.toHaveBeenCalled();
        });

        it('creates the founder of an empty company as an active manager, ignoring a requested role', async () => {
            jest.spyOn(userService, 'findOneByCondition').mockResolvedValue(null);
            const create = jest.spyOn(userService, 'create').mockResolvedValue({ id: 1 } as Users);
            await controller.createFromSingUp({ ...mockUser, companyId: 10, role: Role.Admin, tokenReset: 't' } as never);
            const created = create.mock.calls[0][0] as unknown as Record<string, unknown>;
            expect(created).toEqual(expect.objectContaining({ companyId: 10, role: Role.Manager, isActive: 1 }));
            expect(created).not.toHaveProperty('tokenReset');
        });
    });

    describe('create (staff adds a user)', () => {
        const managerRow = { id: 5, role: Role.Manager, companyId: 10, email: 'm@x.com' };
        beforeEach(() => {
            jest.restoreAllMocks();
            jest.clearAllMocks();
        });

        it('rejects a plain user creating users', async () => {
            jest.spyOn(userService, 'findPolicyUserById').mockResolvedValue({ id: 1, role: Role.User, companyId: 10, email: 'u@x.com' });
            await expect(controller.create({ id: 1 } as Users, mockUser)).rejects.toBeInstanceOf(ForbiddenException);
        });

        it("forces the new user into the caller's own company", async () => {
            jest.spyOn(userService, 'findPolicyUserById').mockResolvedValue(managerRow);
            const create = jest.spyOn(userService, 'create').mockResolvedValue({ id: 9 } as Users);
            await controller.create({ id: 5 } as Users, { ...mockUser, companyId: 20, role: Role.User });
            expect(create.mock.calls[0][0]).toEqual(expect.objectContaining({ companyId: 10, role: Role.User }));
        });

        it('rejects a manager creating an admin', async () => {
            jest.spyOn(userService, 'findPolicyUserById').mockResolvedValue(managerRow);
            await expect(controller.create({ id: 5 } as Users, { ...mockUser, role: Role.Admin })).rejects.toBeInstanceOf(ForbiddenException);
        });

        it('rejects an admin creating a superadmin', async () => {
            jest.spyOn(userService, 'findPolicyUserById').mockResolvedValue({ id: 1, role: Role.Admin, companyId: 10, email: 'a@x.com' });
            const create = jest.spyOn(userService, 'create').mockClear();
            await expect(controller.create({ id: 1 } as Users, { ...mockUser, role: Role.Superadmin })).rejects.toThrow('superadmin cannot be granted');
            expect(create).not.toHaveBeenCalled();
        });

        it('keeps signup forced to the manager role even when superadmin is requested', async () => {
            jest.spyOn(userService, 'findOneByCondition').mockResolvedValue(null);
            const create = jest.spyOn(userService, 'create').mockResolvedValue({ id: 9 } as Users);
            await controller.createFromSingUp({ ...mockUser, companyId: 77, role: Role.Superadmin });
            expect(create.mock.calls[create.mock.calls.length - 1][0]).toEqual(expect.objectContaining({ role: Role.Manager }));
        });
    });

    describe('relations must stay in the user\'s Company', () => {
        beforeEach(() => {
            (userService.create as jest.Mock).mockReset();
            (userService.update as jest.Mock).mockReset();
            (userService.assertRelationsInCompany as jest.Mock).mockReset();
        });

        it('update: checks against the target\'s Company and stops on a foreign relation', async () => {
            jest.spyOn(userService, 'findPolicyUserById').mockImplementation(async (id: number) =>
                ({ id, role: id === 1 ? Role.Admin : Role.User, companyId: 4, email: `u${id}@example.com` }));
            jest.spyOn(userService, 'assertRelationsInCompany').mockRejectedValue(new BadRequestException('invalid relation'));
            await expect(controller.update({ id: 1 } as Users, 2, { chiefId: 99 } as never)).rejects.toBeInstanceOf(BadRequestException);
            expect(userService.assertRelationsInCompany).toHaveBeenCalledWith(4, { chiefId: 99 }, 2);
            expect(userService.update).not.toHaveBeenCalled();
        });

        it('create: checks against the caller\'s Company and stops on a foreign relation', async () => {
            jest.spyOn(userService, 'findPolicyUserById').mockResolvedValue({ id: 1, role: Role.Admin, companyId: 4, email: 'a@example.com' });
            jest.spyOn(userService, 'assertRelationsInCompany').mockRejectedValue(new BadRequestException('invalid relation'));
            await expect(controller.create({ id: 1 } as Users, { jobPosition: '7' } as never)).rejects.toBeInstanceOf(BadRequestException);
            expect(userService.assertRelationsInCompany).toHaveBeenCalledWith(4, { jobPosition: '7' }, null);
            expect(userService.create).not.toHaveBeenCalled();
        });
    });
});
