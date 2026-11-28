import { Role } from '@tslen-workhub/shared';

export type AccessAction = 'read' | 'write' | 'delete' | 'manage' | 'create';

export interface Caller {
    id: number;
    role: Role;
    companyId: number | null;
    email: string;
}

export interface Owner {
    companyId: number | null;
}

export interface ResourcePolicy<O extends Owner = Owner> {
    resolve(id: number, caller: Caller): Promise<O | null>;
    resolveCreate?(
        body: Record<string, unknown>,
        caller: Caller,
    ): Promise<O | null>;
    can(caller: Caller, owner: O, action: AccessAction): boolean;
}

export interface AccessSpec {
    resource: string;
    action: AccessAction;
    source: 'param' | 'query' | 'body';
    key: string;
}
