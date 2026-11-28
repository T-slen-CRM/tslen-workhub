import { Module } from '@nestjs/common';
import { JobPositionService } from './job-position.service';
import { JobPositionController } from './job-position.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JobPosition } from './entities/job-position.entity';
import { JobPositionPolicy } from './job-position.policy';
import { JobPositionRepository } from './job-position.repository';

@Module({
    imports: [TypeOrmModule.forFeature([JobPosition])],
    controllers: [JobPositionController],
    providers: [JobPositionService, JobPositionRepository, JobPositionPolicy],
})
export class JobPositionModule {}
