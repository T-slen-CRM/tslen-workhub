import { Global, Module } from '@nestjs/common';
import { UserAccessNotifier } from './user-access-notifier.service';

/**
 * Its own global module with no imports: UsersModule emits through it and
 * AccessModule imports UsersModule, so hosting it in AccessModule would
 * make a module cycle.
 */
@Global()
@Module({
    providers: [UserAccessNotifier],
    exports: [UserAccessNotifier],
})
export class UserAccessNotifierModule {}
