import { PostsController } from '../../../../src/resources/posts/posts.controller';
import { TestBed } from '@automock/jest';
import { Posts } from '../../../../src/resources/posts/entities/post.entity';
import { DeleteResult } from 'typeorm';
import { Caller } from '../../../../src/common/access/access.types';
import { Role } from '@tslen-workhub/shared';

describe('PostsController', () => {
    let controller: PostsController;
    const mockPost = { id: 1, text: 'test' } as Posts;
    const caller: Caller = { id: 1, role: Role.Manager, companyId: 1, email: 'm@example.com' };

    beforeEach(async () => {
        const { unit } = TestBed.create(PostsController).compile();
        controller = unit;
    });

    it('should be defined', () => {
        expect(controller).toBeDefined();
    });
    it('should call postsService.create', async () => {
        jest.spyOn(controller, 'create').mockResolvedValue(mockPost);
        const result = await controller.create(caller, mockPost);
        expect(controller.create).toHaveBeenCalled();
        expect(result).toEqual(mockPost);
    });
    it('should call postsService.findAll', async () => {
        const mockResponse = [mockPost];
        jest.spyOn(controller, 'findAll').mockResolvedValue(mockResponse);
        const result = await controller.findAll(caller);
        expect(controller.findAll).toHaveBeenCalled();
        expect(result).toEqual(mockResponse);
    });
    it('should call postsService.update', async () => {
        jest.spyOn(controller, 'update').mockResolvedValue(mockPost);
        const result = await controller.update(1, mockPost);
        expect(controller.update).toHaveBeenCalled();
        expect(result).toEqual(mockPost);
    });
    it('should call postsService.like with the caller', async () => {
        jest.spyOn(controller, 'like').mockResolvedValue(mockPost);
        const result = await controller.like(caller, 1);
        expect(controller.like).toHaveBeenCalledWith(caller, 1);
        expect(result).toEqual(mockPost);
    });
    it('should call postsService.delete', async () => {
        jest.spyOn(controller, 'remove').mockResolvedValue({ affected: 1 } as DeleteResult);
        const result = await controller.remove(1);
        expect(controller.remove).toHaveBeenCalled();
        expect(result).toEqual({ affected: 1 });
    });
});
