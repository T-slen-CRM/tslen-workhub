import 'reflect-metadata';
import { readdirSync, statSync } from 'fs';
import { join, resolve } from 'path';
import { Controller, Get } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import {
    Access,
    AuthOnly,
    ACCESS_KEY,
    AUTH_ONLY_KEY,
    RESOURCE_POLICY_KEY,
    TENANT_LIST_KEY,
} from '../../../../src/common/access/access.decorators';
import { AccessSpec } from '../../../../src/common/access/access.types';
import { IS_PUBLIC_KEY } from '../../../../src/resources/auth/decorators/public.guard';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyFn = (...args: any[]) => unknown;

const SRC = resolve(__dirname, '../../../../src');

function walk (dir: string, suffix: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) {
            return walk(full, suffix);
        }
        return full.endsWith(suffix) ? [full] : [];
    });
}

function exportedClasses (file: string): AnyFn[] {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(file) as Record<string, unknown>;
    return Object.values(mod).filter((v): v is AnyFn => typeof v === 'function');
}

/** Route handlers of a controller, including ones inherited from a base class. */
function handlersOf (cls: AnyFn): Array<{ name: string; handler: AnyFn }> {
    const seen = new Set<string>();
    const handlers: Array<{ name: string; handler: AnyFn }> = [];
    for (let proto = cls.prototype; proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === 'constructor' || seen.has(name)) {
                continue;
            }
            seen.add(name);
            const handler = proto[name] as AnyFn;
            if (typeof handler === 'function' && Reflect.hasMetadata(METHOD_METADATA, handler)) {
                handlers.push({ name, handler });
            }
        }
    }
    return handlers;
}

const DECLARATION_KEYS = [IS_PUBLIC_KEY, ACCESS_KEY, TENANT_LIST_KEY, AUTH_ONLY_KEY];

type Route = { id: string; declarations: number; access?: AccessSpec };

/** One entry per HTTP handler with how many access declarations apply to it (handler or class). */
function routesOf (cls: AnyFn): Route[] {
    return handlersOf(cls).map(({ name, handler }) => ({
        id: `${cls.name}.${name}`,
        declarations: DECLARATION_KEYS.filter((key) =>
            Reflect.getMetadata(key, handler) !== undefined || Reflect.getMetadata(key, cls) !== undefined).length,
        access: Reflect.getMetadata(ACCESS_KEY, handler),
    }));
}

function loadRoutes (): Route[] {
    const controllerFiles = [
        ...walk(join(SRC, 'resources'), '.controller.ts'),
        ...walk(join(SRC, 'common'), '.controller.ts'),
    ];
    return controllerFiles.flatMap((file) => exportedClasses(file)
        .filter((cls) => Reflect.hasMetadata(PATH_METADATA, cls))
        .flatMap(routesOf));
}

describe('route coverage (deny by default)', () => {
    const routes = loadRoutes();

    it('finds controllers and handlers', () => {
        expect(routes.length).toBeGreaterThan(50);
    });

    it('every HTTP route has exactly one access declaration', () => {
        expect(routes.filter((r) => r.declarations !== 1).map((r) => `${r.id} (${r.declarations})`)).toEqual([]);
    });

    it('has a resource policy for every declared access resource', () => {
        const policyResources = new Set<string>();
        for (const file of walk(SRC, '.policy.ts')) {
            for (const cls of exportedClasses(file)) {
                const resource = Reflect.getMetadata(RESOURCE_POLICY_KEY, cls);
                if (resource) {
                    policyResources.add(resource);
                }
            }
        }
        const used = routes.flatMap((r) => (r.access ? [r.access.resource] : []));
        expect(used.filter((res) => !policyResources.has(res))).toEqual([]);
    });

    describe('the check itself', () => {
        class Base {
            @Get('inherited')
            inherited () {}
        }
        @Controller('fixture')
        class Fixture extends Base {
            @Get('none')
            none () {}

            @Get('two')
            @AuthOnly()
            @Access('x', 'read')
            two () {}

            @Get('one')
            @AuthOnly()
            one () {}
        }

        it('counts undeclared, doubly declared and inherited handlers', () => {
            expect(routesOf(Fixture as unknown as AnyFn)).toEqual(expect.arrayContaining([
                expect.objectContaining({ id: 'Fixture.none', declarations: 0 }),
                expect.objectContaining({ id: 'Fixture.two', declarations: 2 }),
                expect.objectContaining({ id: 'Fixture.one', declarations: 1 }),
                expect.objectContaining({ id: 'Fixture.inherited', declarations: 0 }),
            ]));
        });

        it('a class-level declaration covers every handler', () => {
            @AuthOnly()
            @Controller('fixture2')
            class ClassLevel {
                @Get('a')
                a () {}
            }
            expect(routesOf(ClassLevel as unknown as AnyFn)).toEqual([expect.objectContaining({ declarations: 1 })]);
        });
    });
});
