import 'reflect-metadata';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, resolve } from 'path';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import {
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
const BASELINE_PATH = join(__dirname, 'undeclared-routes.baseline.json');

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

function handlersOf (cls: AnyFn): Array<{ name: string; handler: AnyFn }> {
    return Object.getOwnPropertyNames(cls.prototype)
        .filter((name) => name !== 'constructor')
        .map((name) => ({ name, handler: cls.prototype[name] as AnyFn }))
        .filter(({ handler }) => typeof handler === 'function' && Reflect.hasMetadata(METHOD_METADATA, handler));
}

function loadRoutes () {
    const controllerFiles = [
        ...walk(join(SRC, 'resources'), '.controller.ts'),
        ...walk(join(SRC, 'common'), '.controller.ts'),
    ];
    const routes: Array<{ id: string; declared: boolean; access?: AccessSpec }> = [];
    for (const file of controllerFiles) {
        for (const cls of exportedClasses(file)) {
            if (!Reflect.hasMetadata(PATH_METADATA, cls)) {
                continue;
            }
            for (const { name, handler } of handlersOf(cls)) {
                const has = (key: string) =>
                    Reflect.getMetadata(key, handler) !== undefined || Reflect.getMetadata(key, cls) !== undefined;
                const access: AccessSpec | undefined = Reflect.getMetadata(ACCESS_KEY, handler);
                routes.push({
                    id: `${cls.name}.${name}`,
                    declared: has(IS_PUBLIC_KEY) || has(ACCESS_KEY) || has(TENANT_LIST_KEY) || has(AUTH_ONLY_KEY),
                    access,
                });
            }
        }
    }
    return routes;
}

describe('route coverage (deny by default)', () => {
    const routes = loadRoutes();
    const undeclared = routes.filter((r) => !r.declared).map((r) => r.id).sort();
    const baseline: string[] = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));

    it('finds controllers and handlers', () => {
        expect(routes.length).toBeGreaterThan(0);
    });

    it('has no new undeclared routes outside the baseline', () => {
        expect(undeclared.filter((r) => !baseline.includes(r))).toEqual([]);
    });

    it('has no baseline entries that are now declared (baseline only shrinks)', () => {
        expect(baseline.filter((r) => !undeclared.includes(r))).toEqual([]);
    });

    it('keeps the baseline sorted and unique', () => {
        expect(baseline).toEqual([...new Set(baseline)].sort());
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
});
