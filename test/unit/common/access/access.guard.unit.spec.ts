import { ExecutionContext, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@tslen-workhub/shared';
import { AccessEvaluator } from '../../../../src/common/access/access-evaluator.service';
import { AccessGuard } from '../../../../src/common/access/access.guard';
import {
    ACCESS_KEY,
    AUTH_ONLY_KEY,
    TENANT_LIST_KEY,
} from '../../../../src/common/access/access.decorators';
import { AccessSpec, Caller } from '../../../../src/common/access/access.types';
import { CallerService } from '../../../../src/common/access/caller.service';
import { IS_PUBLIC_KEY } from '../../../../src/resources/auth/decorators/public.guard';
import { ROLES_KEY } from '../../../../src/common/guards/roles/roles.decorator';

const caller: Caller = { id: 1, role: Role.User, companyId: 1, email: 'u@example.com' };

class DummyController {
    handler () {}
    other () {}
}

function build (meta: Record<string, unknown>, req: Record<string, unknown>, type = 'http') {
    const reflector = {
        getAllAndOverride: jest.fn((key: string) => meta[key]),
    } as unknown as Reflector;
    const callerService = { load: jest.fn().mockResolvedValue(caller) };
    const evaluator = { authorize: jest.fn().mockResolvedValue({ companyId: 1 }) };
    const guard = new AccessGuard(
        reflector,
        callerService as unknown as CallerService,
        evaluator as unknown as AccessEvaluator,
    );
    const request: Record<string, any> = { user: { id: 1 }, params: {}, query: {}, body: {}, ...req };
    const ctx = (handler: string = 'handler') => ({
        getType: () => type,
        getHandler: () => (DummyController.prototype as any)[handler],
        getClass: () => DummyController,
        switchToHttp: () => ({ getRequest: () => request }),
    }) as unknown as ExecutionContext;
    return { guard, callerService, evaluator, request, ctx };
}

describe('AccessGuard', () => {
    afterEach(() => jest.restoreAllMocks());

    it('public handler: true, caller not loaded', async () => {
        const { guard, callerService, ctx } = build({ [IS_PUBLIC_KEY]: true }, {});
        await expect(guard.canActivate(ctx())).resolves.toBe(true);
        expect(callerService.load).not.toHaveBeenCalled();
    });

    it('public handler that also carries @Roles: 403, never silently public', async () => {
        const { guard, callerService, ctx } = build({ [IS_PUBLIC_KEY]: true, [ROLES_KEY]: [Role.Admin] }, {});
        await expect(guard.canActivate(ctx())).rejects.toBeInstanceOf(ForbiddenException);
        expect(callerService.load).not.toHaveBeenCalled();
    });

    it('non-http context: true', async () => {
        const { guard, callerService, ctx } = build({}, {}, 'rpc');
        await expect(guard.canActivate(ctx())).resolves.toBe(true);
        expect(callerService.load).not.toHaveBeenCalled();
    });

    it('no request.user: 401', async () => {
        const { guard, ctx } = build({ [AUTH_ONLY_KEY]: true }, { user: undefined });
        await expect(guard.canActivate(ctx())).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('caller not found: 401', async () => {
        const { guard, callerService, ctx } = build({ [AUTH_ONLY_KEY]: true }, {});
        callerService.load.mockResolvedValue(null);
        await expect(guard.canActivate(ctx())).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it.each([[AUTH_ONLY_KEY], [TENANT_LIST_KEY]])('%s: true and caller set', async (key) => {
        const { guard, request, ctx } = build({ [key]: true }, {});
        await expect(guard.canActivate(ctx())).resolves.toBe(true);
        expect(request.caller).toBe(caller);
    });

    it('param source reads params.id as number', async () => {
        const spec: AccessSpec = { resource: 'task', action: 'read', source: 'param', key: 'id' };
        const { guard, evaluator, ctx } = build({ [ACCESS_KEY]: spec }, { params: { id: '5' } });
        await expect(guard.canActivate(ctx())).resolves.toBe(true);
        expect(evaluator.authorize).toHaveBeenCalledWith(caller, 'task', 'read', 5);
    });

    it('keeps the resolved owner on the request for the handler', async () => {
        const spec: AccessSpec = { resource: 'task', action: 'read', source: 'param', key: 'id' };
        const { guard, request, ctx } = build({ [ACCESS_KEY]: spec }, { params: { id: '5' } });
        await guard.canActivate(ctx());
        expect(request.accessOwner).toEqual({ companyId: 1 });
    });

    it('query source reads query key', async () => {
        const spec: AccessSpec = { resource: 'task', action: 'read', source: 'query', key: 'taskId' };
        const { guard, evaluator, ctx } = build({ [ACCESS_KEY]: spec }, { query: { taskId: '7' } });
        await guard.canActivate(ctx());
        expect(evaluator.authorize).toHaveBeenCalledWith(caller, 'task', 'read', 7);
    });

    it('create passes the whole body', async () => {
        const spec: AccessSpec = { resource: 'task', action: 'create', source: 'body', key: 'id' };
        const body = { projectId: 3 };
        const { guard, evaluator, ctx } = build({ [ACCESS_KEY]: spec }, { body });
        await guard.canActivate(ctx());
        expect(evaluator.authorize).toHaveBeenCalledWith(caller, 'task', 'create', body);
    });

    it.each(['abc', '0', '-1', '1.5', undefined])('invalid id %p: 404', async (id) => {
        const spec: AccessSpec = { resource: 'task', action: 'read', source: 'param', key: 'id' };
        const { guard, evaluator, ctx } = build({ [ACCESS_KEY]: spec }, { params: { id } });
        await expect(guard.canActivate(ctx())).rejects.toBeInstanceOf(NotFoundException);
        expect(evaluator.authorize).not.toHaveBeenCalled();
    });

    it('undeclared handler: 403 (deny by default), after authenticating the caller', async () => {
        const { guard, request, ctx } = build({}, {});
        await expect(guard.canActivate(ctx())).rejects.toBeInstanceOf(ForbiddenException);
        expect(request.caller).toBe(caller);
    });

    it('undeclared handler without a caller is still 401, not 403', async () => {
        const { guard, ctx } = build({}, { user: undefined });
        await expect(guard.canActivate(ctx())).rejects.toBeInstanceOf(UnauthorizedException);
    });

    describe('@Roles, checked against the fresh caller', () => {
        it('JWT says admin but the DB row says user: 403', async () => {
            const { guard, ctx } = build(
                { [AUTH_ONLY_KEY]: true, [ROLES_KEY]: [Role.Admin] },
                { user: { id: 1, role: Role.Admin } },
            );
            await expect(guard.canActivate(ctx())).rejects.toBeInstanceOf(ForbiddenException);
        });

        it('manager on an admin-only route: 403', async () => {
            const { guard, callerService, ctx } = build({ [AUTH_ONLY_KEY]: true, [ROLES_KEY]: [Role.Admin] }, {});
            callerService.load.mockResolvedValue({ ...caller, role: Role.Manager });
            await expect(guard.canActivate(ctx())).rejects.toBeInstanceOf(ForbiddenException);
        });

        it('caller role in the list: passes', async () => {
            const { guard, callerService, ctx } = build({ [AUTH_ONLY_KEY]: true, [ROLES_KEY]: [Role.Admin, Role.Manager] }, {});
            callerService.load.mockResolvedValue({ ...caller, role: Role.Manager });
            await expect(guard.canActivate(ctx())).resolves.toBe(true);
        });

        it('superadmin passes a route that allows Admin', async () => {
            const { guard, callerService, ctx } = build({ [AUTH_ONLY_KEY]: true, [ROLES_KEY]: [Role.Admin] }, {});
            callerService.load.mockResolvedValue({ ...caller, role: Role.Superadmin, companyId: null });
            await expect(guard.canActivate(ctx())).resolves.toBe(true);
        });

        it('superadmin does not pass a route that excludes Admin', async () => {
            const { guard, callerService, ctx } = build({ [AUTH_ONLY_KEY]: true, [ROLES_KEY]: [Role.Manager] }, {});
            callerService.load.mockResolvedValue({ ...caller, role: Role.Superadmin, companyId: null });
            await expect(guard.canActivate(ctx())).rejects.toBeInstanceOf(ForbiddenException);
        });

        it('roles are checked before the resource policy', async () => {
            const spec: AccessSpec = { resource: 'task', action: 'read', source: 'param', key: 'id' };
            const { guard, evaluator, ctx } = build({ [ACCESS_KEY]: spec, [ROLES_KEY]: [Role.Admin] }, { params: { id: '5' } });
            await expect(guard.canActivate(ctx())).rejects.toBeInstanceOf(ForbiddenException);
            expect(evaluator.authorize).not.toHaveBeenCalled();
        });
    });

    describe('superadmin and @TenantList', () => {
        it('superadmin on a list route: 403', async () => {
            const { guard, callerService, ctx } = build({ [TENANT_LIST_KEY]: true }, {});
            callerService.load.mockResolvedValue({ ...caller, role: Role.Superadmin, companyId: null });
            await expect(guard.canActivate(ctx())).rejects.toBeInstanceOf(ForbiddenException);
        });
    });
});
