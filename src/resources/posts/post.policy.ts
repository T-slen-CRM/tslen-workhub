import { Injectable } from '@nestjs/common';
import { Role } from '@tslen-workhub/shared';
import { ResourcePolicyFor } from '../../common/access/access.decorators';
import { AccessAction, Caller, Owner, ResourcePolicy } from '../../common/access/access.types';
import { PostsRepository } from './posts.repository';

/** A post belongs to its company; anyone in it reads, only admins/managers write. */
@Injectable()
@ResourcePolicyFor('post')
export class PostPolicy implements ResourcePolicy<Owner> {
    constructor (private readonly repository: PostsRepository) {}

    async resolve (id: number): Promise<Owner | null> {
        const post = await this.repository.findOne(id);
        return post ? { companyId: post.companyId } : null;
    }

    can (caller: Caller, _owner: Owner, action: AccessAction): boolean {
        if (action === 'read') {
            return true;
        }
        if (action === 'write' || action === 'delete' || action === 'create') {
            return caller.role === Role.Admin || caller.role === Role.Manager;
        }
        return false;
    }
}
