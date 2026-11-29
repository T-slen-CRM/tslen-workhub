import 'reflect-metadata';
import { readdirSync, statSync } from 'fs';
import { join, resolve } from 'path';
import { GATEWAY_METADATA, MESSAGE_MAPPING_METADATA } from '@nestjs/websockets/constants';
import { SocketAuthenticator } from '../../../../src/common/access/socket-authenticator.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyFn = (...args: any[]) => unknown;

const SRC = resolve(__dirname, '../../../../src');

function walk (dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) {
            return walk(full);
        }
        return full.endsWith('.gateway.ts') ? [full] : [];
    });
}

function gateways (): AnyFn[] {
    return walk(SRC).flatMap((file) => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const mod = require(file) as Record<string, unknown>;
        return Object.values(mod).filter((v): v is AnyFn => typeof v === 'function' && Reflect.hasMetadata(GATEWAY_METADATA, v));
    });
}

const hasMessageHandlers = (cls: AnyFn): boolean => Object.getOwnPropertyNames(cls.prototype)
    .some((name) => name !== 'constructor' && Reflect.getMetadata(MESSAGE_MAPPING_METADATA, cls.prototype[name]));

/**
 * Global HTTP guards never reach WebSocket handlers, so a socket's identity
 * is only ever established in its gateway's handleConnection. Every gateway
 * must authenticate there through SocketAuthenticator (JWT in `auth.token`),
 * never from client-supplied ids.
 */
describe('gateway coverage (sockets authenticate on connect)', () => {
    const found = gateways();

    it('finds the gateways', () => {
        expect(found.map((cls) => cls.name).sort()).toEqual(['ChatGateway', 'LiveKitGateway', 'TasksGateway']);
    });

    it('every gateway with message handlers authenticates in handleConnection via SocketAuthenticator', () => {
        const unauthenticated = found
            .filter(hasMessageHandlers)
            .filter((cls) => {
                const params = (Reflect.getMetadata('design:paramtypes', cls) ?? []) as unknown[];
                return typeof cls.prototype.handleConnection !== 'function' || !params.includes(SocketAuthenticator);
            })
            .map((cls) => cls.name);
        expect(unauthenticated).toEqual([]);
    });
});
