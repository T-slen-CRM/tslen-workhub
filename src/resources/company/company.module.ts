import { Module } from '@nestjs/common';
import { CompanyService } from './company.service';
import { CompanyController } from './company.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Company } from './entities/company.entity';
import { CompanySubscriber } from './subscribers/company.subscriber';
import { CompanyPolicy } from './company.policy';
import { CompanyRepository } from './company.repository';
import { ErrorService } from '../../common/services/error/error.service';
import { SlackService } from '../../common/services/slack/slack.service';

@Module({
    imports: [
        TypeOrmModule.forFeature([Company])
    ],
    controllers: [CompanyController],
    providers: [
        CompanyService,
        CompanySubscriber,
        CompanyRepository,
        CompanyPolicy,
        ErrorService,
        SlackService
    ],
})
export class CompanyModule {}
