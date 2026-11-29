import {
    CanActivate,
    ExecutionContext,
    ForbiddenException,
    Injectable,
    Logger,
    NotFoundException,
    UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@tslen-workhub/shared';
import { IS_PUBLIC_KEY } from '../../resources/auth/decorators/public.guard';
import { AccessEvaluator } from './access-evaluator.service';
import { ACCESS_KEY, AUTH_ONLY_KEY, TENANT_LIST_KEY } from './access.decorators';
import { AccessSpec, Caller } from './access.types';
import { CallerService } from './caller.service';
import { ROLES_KEY } from '../guards/roles/roles.decorator';
import { isSuperadmin } from './tenant.util';

@Injectable()
export class AccessGuard implements CanActivate {
    private readonly logger = new Logger(AccessGuard.name);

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
        const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, targets);
        if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) {
            // @Roles needs a caller, which a public route never loads: refuse
            // the contradiction instead of serving the route to anyone.
            if (roles) {
                throw new ForbiddenException('@Roles on a public route');
            }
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

        // Roles come from the caller just re-read from the DB, never from the
        // JWT: a demoted or deactivated user's token still carries the old role.
        if (roles && !this.hasRole(caller, roles)) {
            throw new ForbiddenException();
        }

        const spec = this.reflector.getAllAndOverride<AccessSpec | undefined>(ACCESS_KEY, targets);
        if (spec) {
            // The resolved owner stays on the request so a handler can read
            // facts the policy already loaded (e.g. the project level) without
            // re-querying; see @AccessOwner().
            request.accessOwner = await this.evaluator.authorize(caller, spec.resource, spec.action, this.readTarget(spec, request));
            return true;
        }

        const tenantList = this.reflector.getAllAndOverride<boolean>(TENANT_LIST_KEY, targets);
        if (tenantList && isSuperadmin(caller)) {
            // List queries are scoped to the caller's company and a superadmin
            // has none (ADR 0001); unscoped lists wait for a superadmin UI.
            throw new ForbiddenException('Superadmin lists are not supported yet');
        }
        const declared = tenantList || this.reflector.getAllAndOverride<boolean>(AUTH_ONLY_KEY, targets);
        if (!declared) {
            // Deny by default: every HTTP route must declare @SkipAuth,
            // @AuthOnly, @Access or @TenantList (see the route-coverage test).
            // WebSocket handlers are not checked here yet (Plan 4).
            this.logger.warn(`Denied handler without access declaration: ${context.getClass().name}.${context.getHandler().name}`);
            throw new ForbiddenException();
        }
        return true;
    }

    /** A superadmin acts as a company admin, so it passes wherever Admin does. */
    private hasRole (caller: Caller, roles: Role[]): boolean {
        if (roles.includes(caller.role)) {
            return true;
        }
        return isSuperadmin(caller) && roles.includes(Role.Admin);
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
