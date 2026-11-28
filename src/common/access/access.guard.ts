import {
    CanActivate,
    ExecutionContext,
    Injectable,
    Logger,
    NotFoundException,
    UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../../resources/auth/decorators/public.guard';
import { AccessEvaluator } from './access-evaluator.service';
import { ACCESS_KEY, AUTH_ONLY_KEY, TENANT_LIST_KEY } from './access.decorators';
import { AccessSpec } from './access.types';
import { CallerService } from './caller.service';

@Injectable()
export class AccessGuard implements CanActivate {
    private readonly logger = new Logger(AccessGuard.name);
    private readonly warned = new Set<string>();

    constructor (
        private readonly reflector: Reflector,
        private readonly callerService: CallerService,
        private readonly evaluator: AccessEvaluator,
    ) {}

    async canActivate (context: ExecutionContext): Promise<boolean> {
        if (context.getType() !== 'http') {
            return true;
        }
        const targets = [context.getHandler(), context.getClass()];
        if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) {
            return true;
        }

        const request = context.switchToHttp().getRequest();
        const userId = request.user?.id;
        if (userId === undefined || userId === null) {
            throw new UnauthorizedException();
        }
        const caller = await this.callerService.load(userId);
        if (!caller) {
            throw new UnauthorizedException();
        }
        request.caller = caller;

        const spec = this.reflector.getAllAndOverride<AccessSpec | undefined>(ACCESS_KEY, targets);
        if (spec) {
            // The resolved owner stays on the request so a handler can read
            // facts the policy already loaded (e.g. the project level) without
            // re-querying; see @AccessOwner().
            request.accessOwner = await this.evaluator.authorize(caller, spec.resource, spec.action, this.readTarget(spec, request));
            return true;
        }

        const declared =
            this.reflector.getAllAndOverride<boolean>(TENANT_LIST_KEY, targets) ||
            this.reflector.getAllAndOverride<boolean>(AUTH_ONLY_KEY, targets);
        if (!declared) {
            const name = `${context.getClass().name}.${context.getHandler().name}`;
            if (!this.warned.has(name)) {
                this.warned.add(name);
                this.logger.warn(`Handler without access declaration: ${name}`);
            }
        }
        return true;
    }

    private readTarget (spec: AccessSpec, request: Record<string, any>): number | Record<string, unknown> {
        const source = (spec.source === 'param' ? request.params : request[spec.source]) ?? {};
        if (spec.action === 'create') {
            return source;
        }
        const id = Number(source[spec.key]);
        if (!Number.isInteger(id) || id <= 0) {
            throw new NotFoundException();
        }
        return id;
    }
}
