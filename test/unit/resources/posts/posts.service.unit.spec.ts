import { NotFoundException } from '@nestjs/common';
import { PostsService } from '../../../../src/resources/posts/posts.service';
import { TestBed } from '@automock/jest';
import { PostsRepository } from '../../../../src/resources/posts/posts.repository';
import { Role } from '@tslen-workhub/shared';
import { Caller } from '../../../../src/common/access/access.types';

const caller: Caller = { id: 7, role: Role.Manager, companyId: 3, email: 'm@example.com' };

describe('PostsService', () => {
    let service: PostsService;
    let repository: jest.Mocked<PostsRepository>;

    beforeEach(async () => {
        const { unit, unitRef } = TestBed.create(PostsService).compile();
        service = unit;
        repository = unitRef.get(PostsRepository) as unknown as jest.Mocked<PostsRepository>;
    });

    it('should be defined', () => {
        expect(service).toBeDefined();
    });

    it('create persists only allowlisted fields with owner and company forced from the caller', async () => {
        repository.create.mockImplementation(async (d) => d as never);
        await service.create({ title: 't', text: 'x', companyId: 99, userId: 1, likes: 9, likesOwners: '1', id: 5 } as never, caller);
        expect(repository.create).toHaveBeenCalledWith({
            title: 't', text: 'x', companyId: 3, userId: 7, likes: 0, likesOwners: '',
        });
    });

    it('update ignores a body id, companyId and likes', async () => {
        const stored = { id: 1, companyId: 3, userId: 2, likes: 1, likesOwners: '2', text: 'old' };
        repository.findOne.mockResolvedValue(stored as never);
        repository.save.mockImplementation(async (d) => d as never);
        await service.update(1, { id: 2, companyId: 99, likes: 50, likesOwners: 'x', text: 'new' } as never);
        expect(repository.save).toHaveBeenCalledWith({ ...stored, text: 'new' });
    });

    it('like adds the caller to likesOwners and recomputes likes', async () => {
        repository.findOne.mockResolvedValue({ id: 1, companyId: 3, likes: 1, likesOwners: '2' } as never);
        repository.save.mockImplementation(async (d) => d as never);
        const out = await service.like(1, caller);
        expect(out.likesOwners).toBe('2|7');
        expect(out.likes).toBe(2);
    });

    it('like toggles the caller off again and tolerates empty owners', async () => {
        repository.findOne.mockResolvedValue({ id: 1, companyId: 3, likes: 5, likesOwners: '7' } as never);
        repository.save.mockImplementation(async (d) => d as never);
        const out = await service.like(1, caller);
        expect(out.likesOwners).toBe('');
        expect(out.likes).toBe(0);
    });

    it('like treats null likesOwners as empty', async () => {
        repository.findOne.mockResolvedValue({ id: 1, companyId: 3, likes: null, likesOwners: null } as never);
        repository.save.mockImplementation(async (d) => d as never);
        const out = await service.like(1, caller);
        expect(out.likesOwners).toBe('7');
        expect(out.likes).toBe(1);
    });

    it('like throws NotFoundException when the post no longer exists', async () => {
        repository.findOne.mockResolvedValue(null);
        await expect(service.like(1, caller)).rejects.toBeInstanceOf(NotFoundException);
        expect(repository.save).not.toHaveBeenCalled();
    });

    it('findAll passes the caller to getByRole', async () => {
        repository.getByRole.mockResolvedValue([]);
        await service.findAll(caller);
        expect(repository.getByRole).toHaveBeenCalledWith(caller);
    });
});
