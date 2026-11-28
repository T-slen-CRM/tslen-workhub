import { Injectable, NotFoundException } from '@nestjs/common';
import { BaseAbstractService } from '../../common/services/base/base.abstract.service';
import { Posts } from './entities/post.entity';
import { PostsRepository } from './posts.repository';
import { UploadAbstractService } from '../../common/services/upload/upload.abstract.service';
import { ErrorExceptionMethod } from '../../common/services/error/error.service';
import { Caller } from '../../common/access/access.types';
import { sanitizePostCreate, sanitizePostUpdate } from './posts-write.sanitizer';


@Injectable()
export class PostsService extends BaseAbstractService<Posts> {
    constructor (
    private readonly uploadService: UploadAbstractService,
    protected readonly repository: PostsRepository
    ) {
        super(repository, null);
        this.currentRepository = repository;
    }

    /** Owner and company come from the caller, never from the body. */
    create (data: unknown, caller: Caller): Promise<Posts> {
        return super.create(sanitizePostCreate(data, { id: caller.id, companyId: caller.companyId }) as never);
    }

    /** Only the allowlisted content fields; the URL id is the only id that counts. */
    update (id: number, data: unknown): Promise<Posts> {
        return super.update(id, sanitizePostUpdate(data));
    }

    /** Toggle the caller's like; the counter is recomputed from the owner list. */
    async like (id: number, caller: Caller): Promise<Posts> {
        const post = await this.repository.findOne(id);
        if (!post) {
            throw new NotFoundException();
        }
        const owners = (post.likesOwners ?? '').split('|').filter((owner) => owner !== '');
        const mine = String(caller.id);
        const next = owners.includes(mine) ? owners.filter((owner) => owner !== mine) : [...owners, mine];
        post.likesOwners = next.join('|');
        post.likes = next.length;
        return this.repository.save(post);
    }

    async addImage (file: Express.Multer.File) {
        try {
            const imageUrl: string[] = await this.uploadService.uploadImage(file, 'posts/');
            return { imageUrl: imageUrl[0] };
        }
        catch (e) {
            const errorMessage = `uploadFileToCDN: ${file.originalname}, class: ${this.constructor.name}. Message: ${e.message}`;
            const throwError = { method: ErrorExceptionMethod.NotFound, message: `Cannot upload file to CDN for: ${file.originalname}` };
            await this.errorService.aggregateError(errorMessage, errorMessage, throwError);
        }
    }
}
