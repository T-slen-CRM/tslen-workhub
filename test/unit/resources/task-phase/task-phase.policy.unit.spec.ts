import { Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@tslen-workhub/shared';
import { RESOURCE_POLICY_KEY } from '../../../../src/common/access/access.decorators';
import { Caller } from '../../../../src/common/access/access.types';
import { ProjectAccessInfo } from '../../../../src/resources/task-project/project-access';
import { TaskProjectRepository } from '../../../../src/resources/task-project/task-project.repository';
import { PhaseOwner, TaskPhasePolicy } from '../../../../src/resources/task-phase/task-phase.policy';
import { TaskPhaseRepository } from '../../../../src/resources/task-phase/task-phase.repository';

const user: Caller = { id: 1, role: Role.User, companyId: 1, email: 'u@example.com' };
const admin: Caller = { id: 3, role: Role.Admin, companyId: 1, email: 'a@example.com' };

const member = (level: ProjectAccessInfo['level'], companyId = 1): ProjectAccessInfo => ({ companyId, isMember: true, level });
const nonMember = (companyId = 1): ProjectAccessInfo => ({ companyId, isMember: false, level: null });

function build (infos: Record<number, ProjectAccessInfo | null> = {}, phaseProjectIds: number[] = []) {
    const phases = { findProjectIds: jest.fn().mockResolvedValue(phaseProjectIds) } as unknown as jest.Mocked<TaskPhaseRepository>;
    const projects = {
        findAccessInfo: jest.fn(async (projectId: number) => infos[projectId] ?? null),
    } as unknown as jest.Mocked<TaskProjectRepository>;
    return { policy: new TaskPhasePolicy(phases, projects), phases, projects };
}

const owner = (levels: PhaseOwner['levels'], companyId: number | null = 1): PhaseOwner => ({ companyId, levels });

describe('TaskPhasePolicy', () => {
    beforeEach(() => {
        jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => jest.restoreAllMocks());

    it('is registered for the taskPhase resource', () => {
        expect(new Reflector().get(RESOURCE_POLICY_KEY, TaskPhasePolicy)).toBe('taskPhase');
    });

    describe('resolve', () => {
        it('collects the caller level on every project linked to the phase', async () => {
            const { policy, phases, projects } = build({ 10: member('write'), 11: member('read') }, [10, 11]);
            await expect(policy.resolve(5, user)).resolves.toEqual(owner(['write', 'read']));
            expect(phases.findProjectIds).toHaveBeenCalledWith(5);
            expect(projects.findAccessInfo).toHaveBeenCalledWith(10, user.id);
            expect(projects.findAccessInfo).toHaveBeenCalledWith(11, user.id);
        });

        it('a null member permission counts as write, a non-member is null', async () => {
            const { policy } = build({ 10: member(null), 11: nonMember() }, [10, 11]);
            await expect(policy.resolve(5, user)).resolves.toEqual(owner(['write', null]));
        });

        it('returns null when the phase has no projects', async () => {
            const { policy } = build({}, []);
            await expect(policy.resolve(5, user)).resolves.toBeNull();
        });

        it('returns null and warns when the projects are in two companies', async () => {
            const { policy } = build({ 10: member('write', 1), 11: member('write', 2) }, [10, 11]);
            await expect(policy.resolve(5, user)).resolves.toBeNull();
            expect(Logger.prototype.warn).toHaveBeenCalled();
        });

        it('returns null when a linked project is missing', async () => {
            const { policy } = build({ 10: member('write') }, [10, 99]);
            await expect(policy.resolve(5, user)).resolves.toBeNull();
        });
    });

    describe('resolveCreate', () => {
        it('collects levels for every referenced project', async () => {
            const { policy } = build({ 10: member('write'), 11: member('admin') });
            await expect(policy.resolveCreate({
                projectPhasesRelations: [{ projectId: 10 }, { projectId: '11' }, { projectId: 10 }],
            }, user)).resolves.toEqual(owner(['write', 'admin']));
        });

        it('without relations the owner is the caller company with no levels', async () => {
            const { policy } = build();
            await expect(policy.resolveCreate({ name: 'x' }, user)).resolves.toEqual(owner([]));
            await expect(policy.resolveCreate({ projectPhasesRelations: [] }, user)).resolves.toEqual(owner([]));
        });

        it('returns null for an unknown project', async () => {
            const { policy } = build({ 10: member('write') });
            await expect(policy.resolveCreate({ projectPhasesRelations: [{ projectId: 10 }, { projectId: 99 }] }, user))
                .resolves.toBeNull();
        });

        it('returns null for projects in two companies', async () => {
            const { policy } = build({ 10: member('write', 1), 11: member('write', 2) });
            await expect(policy.resolveCreate({ projectPhasesRelations: [{ projectId: 10 }, { projectId: 11 }] }, user))
                .resolves.toBeNull();
        });

        it('returns null for a malformed projectId', async () => {
            const { policy } = build({ 10: member('write') });
            for (const projectId of [null, undefined, 'abc', '', 0, -1, 1.5, {}]) {
                await expect(policy.resolveCreate({ projectPhasesRelations: [{ projectId }] }, user)).resolves.toBeNull();
            }
            await expect(policy.resolveCreate({ projectPhasesRelations: 'nope' }, user)).resolves.toBeNull();
            await expect(policy.resolveCreate({ projectPhasesRelations: [5] }, user)).resolves.toBeNull();
        });
    });

    describe('can', () => {
        it('phase in projects A(write) and B(read): can read, cannot write or delete', () => {
            const { policy } = build();
            expect(policy.can(user, owner(['write', 'read']), 'read')).toBe(true);
            expect(policy.can(user, owner(['write', 'read']), 'write')).toBe(false);
            expect(policy.can(user, owner(['write', 'read']), 'delete')).toBe(false);
        });

        it('read needs at least one project the caller can read', () => {
            const { policy } = build();
            expect(policy.can(user, owner([null, 'read']), 'read')).toBe(true);
            expect(policy.can(user, owner([null, null]), 'read')).toBe(false);
        });

        it('write and delete need write on every project', () => {
            const { policy } = build();
            expect(policy.can(user, owner(['write', 'admin']), 'write')).toBe(true);
            expect(policy.can(user, owner(['write', 'admin']), 'delete')).toBe(true);
            expect(policy.can(user, owner(['write', null]), 'write')).toBe(false);
        });

        it('create needs write on every referenced project and at least one', () => {
            const { policy } = build();
            expect(policy.can(user, owner(['write']), 'create')).toBe(true);
            expect(policy.can(user, owner(['write', 'read']), 'create')).toBe(false);
            expect(policy.can(user, owner([]), 'create')).toBe(false);
        });

        it('no projects never allows anything', () => {
            const { policy } = build();
            expect(policy.can(admin, owner([]), 'read')).toBe(false);
            expect(policy.can(admin, owner([]), 'write')).toBe(false);
        });

        it('company admin has admin on every project of the company', () => {
            const { policy } = build();
            expect(policy.can(admin, owner([null, null]), 'write')).toBe(true);
            expect(policy.can(admin, owner([null]), 'create')).toBe(true);
            expect(policy.can(admin, owner([null], 2), 'write')).toBe(false);
        });

        it('superadmin evaluated as the company admin can write', () => {
            const { policy } = build();
            const asAdmin: Caller = { id: 9, role: Role.Admin, companyId: 1, email: 's@example.com' };
            expect(policy.can(asAdmin, owner([null, null]), 'delete')).toBe(true);
        });

        it('manage is never allowed', () => {
            const { policy } = build();
            expect(policy.can(admin, owner(['admin']), 'manage')).toBe(false);
        });
    });
});
