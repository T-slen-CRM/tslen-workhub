import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AccessAction, Caller, Owner } from './access.types';
import { ResourcePolicyRegistry } from './resource-policy.registry';
import { effectiveCaller, isSuperadmin, sameTenant } from './tenant.util';

@Injectable()
export class AccessEvaluator {
    constructor (private readonly registry: ResourcePolicyRegistry) {}

    async authorize (
        caller: Caller,
        resource: string,
        action: AccessAction,
        target: number | Record<string, unknown>,
    ): Promise<Owner> {
        const policy = this.registry.get(resource);

        let owner: Owner | null;
        if (action === 'create') {
            const body = target as Record<string, unknown>;
            owner = policy.resolveCreate
                ? await policy.resolveCreate(body, caller)
                : { companyId: caller.companyId };
        } else {
            owner = await policy.resolve(target as number, caller);
        }
        if (!owner) {
            throw new NotFoundException();
        }

        if (isSuperadmin(caller)) {
            if (action === 'read') {
                return owner;
            }
            const eff = effectiveCaller(caller, owner);
            if (!eff || policy.can(eff, owner, action) !== true) {
                throw new ForbiddenException();
            }
            return owner;
        }

        if (!sameTenant(caller, owner)) {
            throw new NotFoundException();
        }
        if (policy.can(caller, owner, action) !== true) {
            throw new ForbiddenException();
        }
        return owner;
    }
}
