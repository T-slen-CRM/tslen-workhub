import { forwardRef, Module } from '@nestjs/common';
import { TaskPhaseService } from './task-phase.service';
import { TaskPhaseController } from './task-phase.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TaskPhaseRepository } from './task-phase.repository';
import { TaskPhase } from './entities/task-phase.entity';
import { OrderInPhase } from './entities/order-in-phase.entity';
import { TaskProjectModule } from '../task-project/task-project.module';
import { TaskPhasePolicy } from './task-phase.policy';

@Module({
    // forwardRef: TaskProjectModule <-> TasksModule form a cycle this module is loaded inside of.
    imports: [TypeOrmModule.forFeature([TaskPhase, OrderInPhase]), forwardRef(() => TaskProjectModule)],
    controllers: [TaskPhaseController],
    providers: [
        TaskPhaseService,
        TaskPhaseRepository,
        TaskPhasePolicy
    ],
    exports: [TaskPhaseRepository],
})
export class TaskPhaseModule {}
