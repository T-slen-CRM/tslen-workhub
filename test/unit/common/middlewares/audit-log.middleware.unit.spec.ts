import { EventEmitter } from 'events';
import { AuditLogMiddleware } from '../../../../src/common/middlewares/audit-log.middleware';
import { AuditLogBufferService } from '../../../../src/resources/audit-log/audit-log-buffer.service';
import { pushAuditChange } from '../../../../src/common/audit-context.storage';

function buildRes (statusCode = 200) {
    const res = new EventEmitter() as unknown as { statusCode: number; on: EventEmitter['on']; emit: EventEmitter['emit'] };
    res.statusCode = statusCode;
    return res;
}

describe('AuditLogMiddleware', () => {
    function buildMiddleware () {
        const enqueue = jest.fn();
        const bufferService = { enqueue } as unknown as AuditLogBufferService;
        return { middleware: new AuditLogMiddleware(bufferService), enqueue };
    }

    it('does nothing for GET requests: calls next and never enqueues, even if finish fires', () => {
        const { middleware, enqueue } = buildMiddleware();
        const req: any = { method: 'GET' };
        const res = buildRes();
        const next = jest.fn();

        middleware.use(req, res as any, next);
        (res as unknown as EventEmitter).emit('finish');

        expect(next).toHaveBeenCalledTimes(1);
        expect(enqueue).not.toHaveBeenCalled();
    });

    it('calls next immediately for a mutation request, before the response finishes', () => {
        const { middleware } = buildMiddleware();
        const req: any = { method: 'POST', headers: {}, params: {} };
        const next = jest.fn();

        middleware.use(req, buildRes() as any, next);

        expect(next).toHaveBeenCalledTimes(1);
    });

    it('enqueues a full entry once the response finishes, with the final status code', () => {
        const { middleware, enqueue } = buildMiddleware();
        const req: any = {
            method: 'POST',
            user: { id: 7 },
            ip: '9.9.9.9',
            headers: { 'user-agent': 'jest' },
            route: { path: '/api/v1/tasks' },
            originalUrl: '/api/v1/tasks',
            params: {},
            body: { title: 'x', password: 'hunter2' },
        };
        const res = buildRes(201);

        middleware.use(req, res as any, jest.fn());
        (res as unknown as EventEmitter).emit('finish');

        expect(enqueue).toHaveBeenCalledWith({
            userId: 7,
            ip: '9.9.9.9',
            userAgent: 'jest',
            method: 'POST',
            route: '/api/v1/tasks',
            resourceType: 'tasks',
            resourceId: null,
            statusCode: 201,
            requestBody: { title: 'x', password: '[REDACTED]' },
            changes: null,
            apiTokenId: null,
        });
    });

    it('records the API token of a token-authenticated request', () => {
        const { middleware, enqueue } = buildMiddleware();
        const req: any = {
            method: 'POST',
            user: { id: 7 },
            apiToken: { id: 42, name: 'Claude Code' },
            headers: {},
            route: { path: '/api/v1/external/tasks' },
            originalUrl: '/api/v1/external/tasks',
            params: {},
            body: {},
        };
        const res = buildRes(201);

        middleware.use(req, res as any, jest.fn());
        (res as unknown as EventEmitter).emit('finish');

        expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ userId: 7, apiTokenId: 42 }));
    });

    it('prefers X-Forwarded-For (the real client, behind the Traefik reverse proxy) over req.ip', () => {
        const { middleware, enqueue } = buildMiddleware();
        const req: any = {
            method: 'POST',
            ip: '10.0.0.5', // Traefik's own address
            headers: { 'x-forwarded-for': '203.0.113.7', 'user-agent': 'jest' },
            route: { path: '/api/v1/tasks' },
            originalUrl: '/api/v1/tasks',
            params: {},
            body: {},
        };
        const res = buildRes(201);

        middleware.use(req, res as any, jest.fn());
        (res as unknown as EventEmitter).emit('finish');

        expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ ip: '203.0.113.7' }));
    });

    it('strips the ::ffff: IPv4-mapped-IPv6 prefix from req.ip when there is no proxy in front (local dev)', () => {
        const { middleware, enqueue } = buildMiddleware();
        const req: any = {
            method: 'POST',
            ip: '::ffff:127.0.0.1',
            headers: {},
            route: { path: '/api/v1/tasks' },
            originalUrl: '/api/v1/tasks',
            params: {},
            body: {},
        };
        const res = buildRes(201);

        middleware.use(req, res as any, jest.fn());
        (res as unknown as EventEmitter).emit('finish');

        expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ ip: '127.0.0.1' }));
    });

    it('records a null userId for an unauthenticated request', () => {
        const { middleware, enqueue } = buildMiddleware();
        const req: any = {
            method: 'DELETE',
            ip: '9.9.9.9',
            headers: {},
            route: { path: '/api/v1/tasks/:id' },
            originalUrl: '/api/v1/tasks/42',
            params: { id: '42' },
            body: {},
        };
        const res = buildRes(401);

        middleware.use(req, res as any, jest.fn());
        (res as unknown as EventEmitter).emit('finish');

        expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
            userId: null,
            resourceType: 'tasks',
            resourceId: '42',
            statusCode: 401,
        }));
    });

    it('attaches accumulated changes from the audit context to the enqueued entry', () => {
        const { middleware, enqueue } = buildMiddleware();
        const req: any = { method: 'PATCH', headers: {}, params: { id: '42' }, route: { path: '/api/v1/tasks/:id' }, originalUrl: '/api/v1/tasks/42', body: {} };
        const res = buildRes(200);
        // Simulate a downstream subscriber pushing a change during next().
        const next = jest.fn(() => {
            pushAuditChange({ entityName: 'Tasks', entityId: 42, action: 'update', fields: [{ field: 'phaseId', from: 3, to: 5 }] });
        });

        middleware.use(req, res as any, next);
        (res as unknown as EventEmitter).emit('finish');

        expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
            resourceType: 'Tasks',
            resourceId: '42',
            changes: [{ entityName: 'Tasks', entityId: 42, action: 'update', fields: [{ field: 'phaseId', from: 3, to: 5 }] }],
        }));
    });

    it('picks Tasks as resourceType over a Notification side effect, even when Notification was pushed first', () => {
        const { middleware, enqueue } = buildMiddleware();
        const req: any = { method: 'PATCH', headers: {}, params: { id: '42' }, route: { path: '/api/v1/tasks/:id' }, originalUrl: '/api/v1/tasks/42', body: {} };
        const res = buildRes(200);
        const next = jest.fn(() => {
            pushAuditChange({ entityName: 'Notification', entityId: 3, action: 'insert', fields: [] });
            pushAuditChange({ entityName: 'Tasks', entityId: 42, action: 'update', fields: [{ field: 'assignee', to: 12 }] });
        });

        middleware.use(req, res as any, next);
        (res as unknown as EventEmitter).emit('finish');

        expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ resourceType: 'Tasks', resourceId: '42' }));
    });

    // A Project's task counter bump (QueryBuilder increment: no entityId), an
    // API token's lastUsedAt touch (likewise) and the old key's alias of a
    // moved task are recorded before the task itself; the task is the subject.
    it('picks the task over id-less updates and a TaskKeyAlias recorded before it', () => {
        const { middleware, enqueue } = buildMiddleware();
        const req: any = { method: 'POST', headers: {}, params: {}, route: { path: '/api/v1/external/tasks' }, originalUrl: '/api/v1/external/tasks', body: {} };
        const res = buildRes(201);
        const next = jest.fn(() => {
            pushAuditChange({ entityName: 'ApiToken', entityId: undefined, action: 'update', fields: [{ field: 'lastUsedAt', to: 'now' }] });
            pushAuditChange({ entityName: 'TaskProject', entityId: undefined, action: 'update', fields: [{ field: 'lastTaskNumber' }] });
            pushAuditChange({ entityName: 'TaskKeyAlias', entityId: 5, action: 'insert', fields: [{ field: 'number', to: 3 }] });
            pushAuditChange({ entityName: 'Tasks', entityId: 13, action: 'insert', fields: [{ field: 'title', to: 'x' }] });
        });

        middleware.use(req, res as any, next);
        (res as unknown as EventEmitter).emit('finish');

        expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ resourceType: 'Tasks', resourceId: '13' }));
    });

    it('falls back to the URL when the only change has no entityId', () => {
        const { middleware, enqueue } = buildMiddleware();
        const req: any = { method: 'DELETE', headers: {}, params: { id: '5' }, route: { path: '/api/v1/api-tokens/:id' }, originalUrl: '/api/v1/api-tokens/5', body: {} };
        const res = buildRes(200);
        const next = jest.fn(() => {
            pushAuditChange({ entityName: 'ApiToken', entityId: undefined, action: 'update', fields: [{ field: 'revokedAt', to: 'now' }] });
        });

        middleware.use(req, res as any, next);
        (res as unknown as EventEmitter).emit('finish');

        expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ resourceType: 'api-tokens', resourceId: '5' }));
    });

    it('falls back to the URL-derived resourceType and a null changes field when nothing changed', () => {
        const { middleware, enqueue } = buildMiddleware();
        const req: any = { method: 'POST', headers: {}, params: {}, route: { path: '/api/v1/company' }, originalUrl: '/api/v1/company', body: {} };
        const res = buildRes(201);

        middleware.use(req, res as any, jest.fn());
        (res as unknown as EventEmitter).emit('finish');

        expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ resourceType: 'company', changes: null }));
    });
});
