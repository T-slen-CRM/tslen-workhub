import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Role } from '@tslen-workhub/shared';
import { AccessEvaluator } from '../../../../src/common/access/access-evaluator.service';
import { Caller, ResourcePolicy } from '../../../../src/common/access/access.types';
import { ResourcePolicyRegistry } from '../../../../src/common/access/resource-policy.registry';

const user: Caller = { id: 1, role: Role.User, companyId: 1, email: 'u@example.com' };
const superadmin: Caller = { id: 9, role: Role.Superadmin, companyId: null, email: 's@example.com' };

function build (policy: Partial<ResourcePolicy>) {
    const full = { resolve: jest.fn(), can: jest.fn(), ...policy } as unknown as ResourcePolicy;
    const registry = { get: jest.fn().mockReturnValue(full) } as unknown as ResourcePolicyRegistry;
    return { evaluator: new AccessEvaluator(registry), policy: full };
}

describe('AccessEvaluator.authorize', () => {
    it('404 when resolve returns null', async () => {
        const { evaluator, policy } = build({});
        (policy.resolve as jest.Mock).mockResolvedValue(null);
        await expect(evaluator.authorize(user, 'r', 'read', 5)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('404 for another company', async () => {
        const { evaluator, policy } = build({});
        (policy.resolve as jest.Mock).mockResolvedValue({ companyId: 2 });
        await expect(evaluator.authorize(user, 'r', 'read', 5)).rejects.toBeInstanceOf(NotFoundException);
        expect(policy.can).not.toHaveBeenCalled();
    });

    it('403 when same company and can is false', async () => {
        const { evaluator, policy } = build({});
        (policy.resolve as jest.Mock).mockResolvedValue({ companyId: 1 });
        (policy.can as jest.Mock).mockReturnValue(false);
        await expect(evaluator.authorize(user, 'r', 'write', 5)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('returns owner when can is true', async () => {
        const { evaluator, policy } = build({});
        (policy.resolve as jest.Mock).mockResolvedValue({ companyId: 1 });
        (policy.can as jest.Mock).mockReturnValue(true);
        await expect(evaluator.authorize(user, 'r', 'write', 5)).resolves.toEqual({ companyId: 1 });
    });

    it('superadmin read skips can', async () => {
        const { evaluator, policy } = build({});
        (policy.resolve as jest.Mock).mockResolvedValue({ companyId: 2 });
        await expect(evaluator.authorize(superadmin, 'r', 'read', 5)).resolves.toEqual({ companyId: 2 });
        expect(policy.can).not.toHaveBeenCalled();
    });

    it('superadmin write is evaluated as admin of owner company', async () => {
        const { evaluator, policy } = build({});
        (policy.resolve as jest.Mock).mockResolvedValue({ companyId: 2 });
        (policy.can as jest.Mock).mockReturnValue(true);
        await evaluator.authorize(superadmin, 'r', 'write', 5);
        expect(policy.can).toHaveBeenCalledWith(
            expect.objectContaining({ role: Role.Admin, companyId: 2 }),
            { companyId: 2 },
            'write',
        );
    });

    it('superadmin write on null-company owner is 403', async () => {
        const { evaluator, policy } = build({});
        (policy.resolve as jest.Mock).mockResolvedValue({ companyId: null });
        await expect(evaluator.authorize(superadmin, 'r', 'write', 5)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('superadmin write denied by can is 403', async () => {
        const { evaluator, policy } = build({});
        (policy.resolve as jest.Mock).mockResolvedValue({ companyId: 2 });
        (policy.can as jest.Mock).mockReturnValue(false);
        await expect(evaluator.authorize(superadmin, 'r', 'write', 5)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('create uses resolveCreate with the body', async () => {
        const resolveCreate = jest.fn().mockResolvedValue({ companyId: 1 });
        const { evaluator, policy } = build({ resolveCreate });
        (policy.can as jest.Mock).mockReturnValue(true);
        const body = { projectId: 3 };
        await expect(evaluator.authorize(user, 'r', 'create', body)).resolves.toEqual({ companyId: 1 });
        expect(resolveCreate).toHaveBeenCalledWith(body, user);
        expect(policy.resolve).not.toHaveBeenCalled();
    });

    it('create without resolveCreate defaults to caller company', async () => {
        const { evaluator, policy } = build({});
        (policy.can as jest.Mock).mockReturnValue(true);
        await expect(evaluator.authorize(user, 'r', 'create', {})).resolves.toEqual({ companyId: 1 });
    });

    it('create with resolveCreate null is 404', async () => {
        const { evaluator } = build({ resolveCreate: jest.fn().mockResolvedValue(null) });
        await expect(evaluator.authorize(user, 'r', 'create', {})).rejects.toBeInstanceOf(NotFoundException);
    });
});

describe('AccessEvaluator fail-closed', () => {
    it('403 when can returns a Promise (not === true)', async () => {
        const { evaluator, policy } = build({});
        (policy.resolve as jest.Mock).mockResolvedValue({ companyId: 1 });
        (policy.can as jest.Mock).mockReturnValue(Promise.resolve(true) as unknown as boolean);
        await expect(evaluator.authorize(user, 'r', 'write', 5)).rejects.toBeInstanceOf(ForbiddenException);
    });
});
