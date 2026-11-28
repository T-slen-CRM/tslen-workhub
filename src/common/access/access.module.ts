import { Global, Module } from '@nestjs/common';
import { APP_GUARD, DiscoveryModule } from '@nestjs/core';
import { UsersModule } from '../../resources/users/users.module';
import { AccessEvaluator } from './access-evaluator.service';
import { AccessGuard } from './access.guard';
import { CallerService } from './caller.service';
import { ResourcePolicyRegistry } from './resource-policy.registry';

@Global()
@Module({
    imports: [DiscoveryModule, UsersModule],
    providers: [
        CallerService,
        ResourcePolicyRegistry,
        AccessEvaluator,
        { provide: APP_GUARD, useClass: AccessGuard },
    ],
    exports: [CallerService, ResourcePolicyRegistry, AccessEvaluator],
})
export class AccessModule {}
