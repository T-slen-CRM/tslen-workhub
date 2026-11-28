import { Injectable, OnModuleInit } from '@nestjs/common';
import { DiscoveryService, Reflector } from '@nestjs/core';
import { RESOURCE_POLICY_KEY } from './access.decorators';
import { ResourcePolicy } from './access.types';

@Injectable()
export class ResourcePolicyRegistry implements OnModuleInit {
    private readonly policies = new Map<string, ResourcePolicy>();

    constructor (
        private readonly discovery: DiscoveryService,
        private readonly reflector: Reflector,
    ) {}

    onModuleInit (): void {
        for (const wrapper of this.discovery.getProviders()) {
            const { instance, metatype } = wrapper;
            if (!instance || !metatype) {
                continue;
            }
            const resource = this.reflector.get<string | undefined>(
                RESOURCE_POLICY_KEY,
                metatype,
            );
            if (!resource) {
                continue;
            }
            if (this.policies.has(resource)) {
                throw new Error(
                    `Duplicate resource policy registered for "${resource}"`,
                );
            }
            this.policies.set(resource, instance as ResourcePolicy);
        }
    }

    get (resource: string): ResourcePolicy {
        const policy = this.policies.get(resource);
        if (!policy) {
            throw new Error(`No resource policy registered for "${resource}"`);
        }
        return policy;
    }

    has (resource: string): boolean {
        return this.policies.has(resource);
    }
}
