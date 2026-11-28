import { SetMetadata } from '@nestjs/common';
import { AccessAction, AccessSpec } from './access.types';

export const ACCESS_KEY = 'access';
export const TENANT_LIST_KEY = 'tenantList';
export const AUTH_ONLY_KEY = 'authOnly';
export const RESOURCE_POLICY_KEY = 'resourcePolicy';

export function Access (
    resource: string,
    action: AccessAction,
    opts?: { source?: AccessSpec['source']; key?: string },
): MethodDecorator {
    const spec: AccessSpec = {
        resource,
        action,
        source: opts?.source ?? 'param',
        key: opts?.key ?? 'id',
    };
    return SetMetadata(ACCESS_KEY, spec);
}

export function TenantList (): MethodDecorator & ClassDecorator {
    return SetMetadata(TENANT_LIST_KEY, true);
}

export function AuthOnly (): MethodDecorator & ClassDecorator {
    return SetMetadata(AUTH_ONLY_KEY, true);
}

export function ResourcePolicyFor (resource: string): ClassDecorator {
    return SetMetadata(RESOURCE_POLICY_KEY, resource);
}
