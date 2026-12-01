import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLog } from './entities/audit-log.entity';
import { AuditLogRepository } from './audit-log.repository';
import { AuditLogBufferService } from './audit-log-buffer.service';
import { AuditLogMiddleware } from '../../common/middlewares/audit-log.middleware';
import { AuditLogWsInterceptor } from '../../common/interceptors/audit-log-ws.interceptor';
import { AuditLogSubscriber } from './audit-log.subscriber';
import { AuditLogLabelResolverService } from './audit-log-label-resolver.service';
import { AuditLogService } from './audit-log.service';
import { AuditLogController } from './audit-log.controller';
import { ProjectActivityController } from './project-activity.controller';
import { ProjectActivityPolicy } from './project-activity.policy';
import { UsersModule } from '../users/users.module';
import { TaskPhaseModule } from '../task-phase/task-phase.module';
import { TaskProjectModule } from '../task-project/task-project.module';

@Module({
    imports: [
        TypeOrmModule.forFeature([AuditLog]),
        UsersModule,
        TaskPhaseModule,
        // forwardRef: TaskProjectModule <-> TasksModule form a cycle this module is loaded inside of.
        forwardRef(() => TaskProjectModule),
    ],
    controllers: [AuditLogController, ProjectActivityController],
    providers: [
        AuditLogRepository,
        AuditLogBufferService,
        AuditLogMiddleware,
        AuditLogLabelResolverService,
        AuditLogSubscriber,
        AuditLogService,
        AuditLogWsInterceptor,
        ProjectActivityPolicy,
    ],
    exports: [AuditLogMiddleware, AuditLogBufferService, AuditLogWsInterceptor, AuditLogService],
})
export class AuditLogModule {}
