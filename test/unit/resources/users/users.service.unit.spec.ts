import { TestBed } from '@automock/jest';
import { UsersService } from '../../../../src/resources/users/users.service';
import { UsersRepository } from '../../../../src/resources/users/users.repository';
import { mockUser } from '../../../shared/users';
import { Users } from '../../../../src/resources/users/entities/users.entity';
import { BadRequestException } from '@nestjs/common';

describe('Users Service Unit Test', () => {
    let userService: UsersService;
    let usersRepository: UsersRepository;
    beforeAll(() => {
        const { unit, unitRef } = TestBed.create(UsersService).compile();
        userService = unit;
        usersRepository = unitRef.get(UsersRepository);
    });
    it('should be defined', () => {
        expect(userService).toBeDefined();
    });

    it('should hash a value', async () => {
        const value = 'test';
        const hashedValue = 'hashedValue';
        jest.spyOn(userService, 'hashValue').mockResolvedValue(hashedValue);

        const result = await userService.hashValue(value);
        expect(result).toEqual(hashedValue);
    });

    it('should compare hashed values', async () => {
        const value = 'test';
        const hashedValue = 'hashedValue';
        jest.spyOn(userService, 'compareHashedValues').mockResolvedValue(true);

        const result = await userService.compareHashedValues(value, hashedValue);
        expect(result).toEqual(true);
    });
    it('should get birthday anniversary', async () => {
        const result = mockUser;
        jest.spyOn(userService, 'getBirthdayAnniversary').mockResolvedValue(mockUser as unknown as Users);

        const res = await userService.getBirthdayAnniversary(mockUser as unknown as Users);
        expect(res).toEqual(result);
    });
    it('should get users with relations by date range', async () => {
        const result = [mockUser];
        jest.spyOn(userService, 'getUsersWithRelationsByDateRange').mockResolvedValue([mockUser] as unknown as Users[]);

        const res = await userService.getUsersWithRelationsByDateRange(mockUser as unknown as Users, { startDate: new Date(), endDate: new Date() });
        expect(res).toEqual(result);
    });
    it('should get profile avatar', () => {
        const fileName = '1_avatar.jpg';
        const result = { file: fileName, settings: { root: '' } };
        jest.spyOn(userService, 'getProfileAvatar').mockReturnValue(result);
        expect(userService.getProfileAvatar(mockUser as unknown as Users, fileName)).toEqual(result);
    });
    it('forwards the date range to the repository when finding a user by id', async () => {
        const startDate = new Date('2026-06-01T00:00:00.000Z');
        const endDate = new Date('2026-06-30T00:00:00.000Z');
        jest.spyOn(usersRepository, 'getOneWithRelations').mockResolvedValue(mockUser as unknown as Users);

        await userService.findOneById(1, mockUser as unknown as Users, { startDate, endDate });

        expect(usersRepository.getOneWithRelations).toHaveBeenCalledWith(1, mockUser, { startDate, endDate });
    });

    it('forwards to the repository when finding the lookup list', async () => {
        const result = [{ id: 1, firstName: 'A', lastName: 'B', avatar: '' }];
        jest.spyOn(usersRepository, 'getLookupList').mockResolvedValue(result as unknown as Users[]);

        const res = await userService.findLookupList(mockUser as unknown as Users);

        expect(usersRepository.getLookupList).toHaveBeenCalledWith(mockUser);
        expect(res).toEqual(result);
    });

    it('should get profile avatar path', () => {
        const fileName = '1_avatar.jpg';
        const result = 'http://localhost:3000/api/v1/profile-avatar/1_avatar.jpg';
        jest.spyOn(userService, 'getProfileAvatarPath').mockReturnValue(result);
        expect(userService.getProfileAvatarPath(fileName)).toEqual(result);
    });
    it('update always targets the id argument, even if the dto carries another id', async () => {
        const save = jest.spyOn(usersRepository, 'updateOneWithRelations').mockResolvedValue({ id: 1 } as Users);
        await userService.update(1, { id: 99, firstName: 'x' } as never);
        expect(save).toHaveBeenCalledWith(expect.objectContaining({ id: 1, firstName: 'x' }));
    });

    describe('assertRelationsInCompany', () => {
        beforeEach(() => (usersRepository.countInCompany as jest.Mock).mockReset());

        it('passes when the update references nothing', async () => {
            const count = jest.spyOn(usersRepository, 'countInCompany');
            await expect(userService.assertRelationsInCompany(1, { firstName: 'Ann' }, 10)).resolves.toBeUndefined();
            expect(count).not.toHaveBeenCalled();
        });

        it('passes when every referenced id is in the company', async () => {
            jest.spyOn(usersRepository, 'countInCompany').mockImplementation(async (_t, ids) => ids.length);
            await expect(userService.assertRelationsInCompany(1, { chiefId: 2, jobPosition: '4' }, 10)).resolves.toBeUndefined();
            expect(usersRepository.countInCompany).toHaveBeenCalledWith('users', [2], 1);
            expect(usersRepository.countInCompany).toHaveBeenCalledWith('jobPosition', [4], 1);
        });

        it('400 when a referenced id is in another company (or does not exist)', async () => {
            jest.spyOn(usersRepository, 'countInCompany').mockImplementation(async (table) => (table === 'usersGroup' ? 0 : 1));
            await expect(userService.assertRelationsInCompany(1, {
                chiefId: 2,
                userRelationToGroups: [{ groupId: 7 }],
            }, 10)).rejects.toBeInstanceOf(BadRequestException);
        });

        it('400 for a non-integer id without querying', async () => {
            const count = jest.spyOn(usersRepository, 'countInCompany');
            await expect(userService.assertRelationsInCompany(1, { chiefId: 'abc' }, 10)).rejects.toBeInstanceOf(BadRequestException);
            expect(count).not.toHaveBeenCalled();
        });

        it('400 for any relation when the company is null', async () => {
            await expect(userService.assertRelationsInCompany(null, { chiefId: 2 }, 10)).rejects.toBeInstanceOf(BadRequestException);
        });

        describe('cascaded relation rows', () => {
            beforeEach(() => {
                jest.spyOn(usersRepository, 'countInCompany').mockImplementation(async (_t, ids) => ids.length);
                (usersRepository.countOwnedByUser as jest.Mock).mockReset();
            });

            it("passes when every row id already belongs to the user being edited", async () => {
                jest.spyOn(usersRepository, 'countOwnedByUser').mockImplementation(async (_t, ids) => ids.length);
                await expect(userService.assertRelationsInCompany(1, { userRelationToGroups: [{ id: 3, groupId: 7 }] }, 10))
                    .resolves.toBeUndefined();
                expect(usersRepository.countOwnedByUser).toHaveBeenCalledWith('userRelationToGroup', [3], 10);
            });

            it("400 when a row id belongs to someone else (another Company's row included)", async () => {
                jest.spyOn(usersRepository, 'countOwnedByUser').mockResolvedValue(0);
                await expect(userService.assertRelationsInCompany(1, { userRelationToGroups: [{ id: 3, groupId: 7 }] }, 10))
                    .rejects.toBeInstanceOf(BadRequestException);
            });

            it('400 for any row id on create, where no row can belong to the user yet', async () => {
                const owned = jest.spyOn(usersRepository, 'countOwnedByUser');
                await expect(userService.assertRelationsInCompany(1, { daysOff: { id: 3 } }, null))
                    .rejects.toBeInstanceOf(BadRequestException);
                expect(owned).not.toHaveBeenCalled();
            });

            it('rows without ids are new rows and need no ownership check', async () => {
                const owned = jest.spyOn(usersRepository, 'countOwnedByUser');
                await expect(userService.assertRelationsInCompany(1, { userRelationToGroups: [{ groupId: 7 }] }, null))
                    .resolves.toBeUndefined();
                expect(owned).not.toHaveBeenCalled();
            });
        });
    });

    describe('update → access-change event', () => {
        let notifier: { notify: jest.Mock };
        const before = { id: 2, role: 'user', companyId: 1, email: 'u@example.com', isActive: 1, lastDayInCompany: null };

        beforeEach(() => {
            notifier = { notify: jest.fn() };
            (userService as unknown as { userAccessNotifier: unknown }).userAccessNotifier = notifier;
            jest.spyOn(usersRepository, 'updateOneWithRelations').mockResolvedValue({ id: 2 } as never);
            jest.spyOn(userService, 'findPolicyUserById').mockResolvedValue(before as never);
        });
        afterEach(() => jest.restoreAllMocks());

        it.each([
            ['isActive', { isActive: 0 }],
            ['role', { role: 'manager' }],
            ['companyId', { companyId: 3 }],
            ['lastDayInCompany', { lastDayInCompany: new Date('2026-01-01T00:00:00Z') }],
        ])('notifies when %s changes', async (_field, update) => {
            await userService.update(2, update as never);
            expect(notifier.notify).toHaveBeenCalledWith(2);
        });

        it('does not notify when the whole form is re-sent unchanged', async () => {
            await userService.update(2, { role: 'user', isActive: 1, companyId: 1, lastDayInCompany: null, firstName: 'Ann' } as never);
            expect(notifier.notify).not.toHaveBeenCalled();
        });

        it('a profile-only update neither looks the user up nor notifies', async () => {
            await userService.update(2, { firstName: 'Ann' } as never);
            expect(userService.findPolicyUserById).not.toHaveBeenCalled();
            expect(notifier.notify).not.toHaveBeenCalled();
        });
    });
});
