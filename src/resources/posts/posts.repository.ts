import { BaseAbstractRepository } from '../../common/repositories/base/base.abstract.repository';
import { Posts } from './entities/post.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Caller } from '../../common/access/access.types';
import { Role } from '@tslen-workhub/shared';

export class PostsRepository extends BaseAbstractRepository<Posts>{
    constructor (
    @InjectRepository(Posts)
    private readonly postsRepository: Repository<Posts>
    ) {
        super(postsRepository);
    }
    getByRole (user: Pick<Caller, 'role' | 'companyId'>): Promise<Posts[]> {
        // A null companyId would be dropped from `where` by TypeORM and match everything.
        if (user.role !== Role.Superadmin && user.companyId === null) {
            return Promise.resolve([]);
        }
        return this.postsRepository.find({
            where: user.role === Role.Superadmin ? {} : { companyId: user.companyId },
            order: {
                createdAt: 'DESC'
            }
        })
    }
}
