import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AccessModule } from '../../../../src/common/access/access.module';
import { SocketAuthenticator } from '../../../../src/common/access/socket-authenticator.service';
import { UsersModule } from '../../../../src/resources/users/users.module';
import { UsersRepository } from '../../../../src/resources/users/users.repository';
import { UsersService } from '../../../../src/resources/users/users.service';

@Global()
@Module({
    providers: [
        { provide: UsersRepository, useValue: {} },
        { provide: UsersService, useValue: {} },
    ],
    exports: [UsersRepository, UsersService],
})
class FakeUsersModule {}

/**
 * Compiles the real AccessModule DI graph (only UsersModule, which needs a
 * database, is swapped for a stub) so a provider that can't be resolved
 * fails here instead of at app boot. JwtModule in AuthModule is not global,
 * so nothing outside AccessModule may be relied on for JwtService.
 */
describe('AccessModule', () => {
    it('resolves SocketAuthenticator with only its own module graph', async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), AccessModule],
        })
            .overrideModule(UsersModule)
            .useModule(FakeUsersModule)
            .compile();

        expect(moduleRef.get(SocketAuthenticator)).toBeInstanceOf(SocketAuthenticator);
    });
});
