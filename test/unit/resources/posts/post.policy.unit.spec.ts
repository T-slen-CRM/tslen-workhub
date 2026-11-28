import { Reflector } from '@nestjs/core';
import { Role } from '@tslen-workhub/shared';
import { RESOURCE_POLICY_KEY } from '../../../../src/common/access/access.decorators';
import { Caller } from '../../../../src/common/access/access.types';
import { PostPolicy } from '../../../../src/resources/posts/post.policy';
import { PostsRepository } from '../../../../src/resources/posts/posts.repository';

const make = (role: Role, companyId: number | null = 1): Caller => ({ id: 1, role, companyId, email: 'u@example.com' });

function build () {
    const repository = { findOne: jest.fn() } as unknown as jest.Mocked<PostsRepository>;
    return { policy: new PostPolicy(repository), repository };
}

describe('PostPolicy', () => {
    it('is registered for the post resource', () => {
        expect(new Reflector().get(RESOURCE_POLICY_KEY, PostPolicy)).toBe('post');
    });

    it('resolve returns the post company', async () => {
        const { policy, repository } = build();
        repository.findOne.mockResolvedValue({ id: 5, companyId: 2 } as never);
        await expect(policy.resolve(5)).resolves.toEqual({ companyId: 2 });
        expect(repository.findOne).toHaveBeenCalledWith(5);
    });

    it('resolve returns null for a missing post', async () => {
        const { policy, repository } = build();
        repository.findOne.mockResolvedValue(null);
        await expect(policy.resolve(5)).resolves.toBeNull();
    });

    it('any role can read', () => {
        const { policy } = build();
        for (const role of [Role.User, Role.Manager, Role.Admin]) {
            expect(policy.can(make(role), { companyId: 1 }, 'read')).toBe(true);
        }
    });

    it('admin and manager can write, delete and create', () => {
        const { policy } = build();
        for (const role of [Role.Admin, Role.Manager]) {
            for (const action of ['write', 'delete', 'create'] as const) {
                expect(policy.can(make(role), { companyId: 1 }, action)).toBe(true);
            }
        }
    });

    it('a plain user cannot write, delete or create', () => {
        const { policy } = build();
        for (const action of ['write', 'delete', 'create'] as const) {
            expect(policy.can(make(Role.User), { companyId: 1 }, action)).toBe(false);
        }
    });

    it('nobody can manage', () => {
        const { policy } = build();
        expect(policy.can(make(Role.Admin), { companyId: 1 }, 'manage')).toBe(false);
    });
});
