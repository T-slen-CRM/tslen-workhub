import { Global, Module } from '@nestjs/common';
import { APP_GUARD, DiscoveryModule } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { UsersModule } from '../../resources/users/users.module';
import { AccessEvaluator } from './access-evaluator.service';
import { AccessGuard } from './access.guard';
import { CallerService } from './caller.service';
import { ResourcePolicyRegistry } from './resource-policy.registry';
import { SocketAuthenticator } from './socket-authenticator.service';

@Global()
@Module({
    imports: [DiscoveryModule, UsersModule],
    providers: [
        CallerService,
        ResourcePolicyRegistry,
        AccessEvaluator,
        SocketAuthenticator,
        // AuthModule's JwtModule is not global (its `global: true` sits in
        // the factory's options, where it has no effect), so provide a bare
        // JwtService here like the other modules do; SocketAuthenticator
        // passes the secret to verifyAsync explicitly.
        JwtService,
        { provide: APP_GUARD, useClass: AccessGuard },
    ],
    exports: [CallerService, ResourcePolicyRegistry, AccessEvaluator, SocketAuthenticator],
})
export class AccessModule {}
