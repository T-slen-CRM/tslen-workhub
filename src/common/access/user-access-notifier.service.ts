import { Injectable, Logger } from '@nestjs/common';

type Listener = (userId: number) => unknown;

/**
 * In-process signal that a user's access may have changed (deactivated,
 * role, Company or last day changed). Live connections listen so they can
 * drop or re-scope the user's sockets. A failing listener never fails the
 * change that triggered it.
 */
@Injectable()
export class UserAccessNotifier {
    private readonly logger = new Logger(UserAccessNotifier.name);
    private readonly listeners: Listener[] = [];

    onChange (listener: Listener): void {
        this.listeners.push(listener);
    }

    async notify (userId: number): Promise<void> {
        for (const listener of this.listeners) {
            try {
                await listener(userId);
            } catch (error) {
                this.logger.error(`access-change listener failed for user ${userId}: ${(error as Error)?.message}`);
            }
        }
    }
}
