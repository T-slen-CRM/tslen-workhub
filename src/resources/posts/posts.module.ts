import { Module } from '@nestjs/common';
import { PostsService } from './posts.service';
import { PostsController } from './posts.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Posts } from './entities/post.entity';
import { PostPolicy } from './post.policy';
import { PostsRepository } from './posts.repository';
import { StorageModule } from '../../common/services/storage/storage.module';

@Module({
    imports: [
        TypeOrmModule.forFeature([Posts]),
        StorageModule
    ],
    controllers: [PostsController],
    providers: [
        PostsService,
        PostsRepository,
        PostPolicy,
    ],
})
export class PostsModule {}
