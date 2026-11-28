import { TestBed } from '@automock/jest';
import { UsersService } from '../../../../src/resources/users/users.service';
import { UsersRepository } from '../../../../src/resources/users/users.repository';
import { mockUser } from '../../../shared/users';
import { Users } from '../../../../src/resources/users/entities/users.entity';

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
});
