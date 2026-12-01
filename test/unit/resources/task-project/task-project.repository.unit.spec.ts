import { FindOperator, Repository } from 'typeorm';
import { TestBed } from '@automock/jest';
import { TaskProjectRepository } from '../../../../src/resources/task-project/task-project.repository';
import { TaskProject } from '../../../../src/resources/task-project/entities/task-project.entity';
import { mockedTaskProject } from '../../../shared/task-project';
import { CreateTaskProjectDto } from '../../../../src/resources/task-project/dto/create-task-project.dto';
import { activeUserCondition } from '../../../../src/resources/users/utils/active-user-condition.util';
import { Role } from '@tslen-workhub/shared';
import { TaskProjectPermission } from '../../../../src/resources/task-project/entities/task-project-permission.entity';
import { ProjectPhasesRelation } from '../../../../src/resources/task-project/entities/project-phases-relation.entity';
import { TaskPhase } from '../../../../src/resources/task-phase/entities/task-phase.entity';
import { Users } from '../../../../src/resources/users/entities/users.entity';
import { Caller } from '../../../../src/common/access/access.types';

const userCaller: Caller = { id: 1, role: Role.User, companyId: 4, email: 'u@example.com' };
const adminCaller: Caller = { id: 3, role: Role.Admin, companyId: 4, email: 'a@example.com' };
const superadminCaller: Caller = { id: 9, role: Role.Superadmin, companyId: null, email: 's@example.com' };
const noCompanyCaller: Caller = { id: 5, role: Role.User, companyId: null, email: 'n@example.com' };

/**
 * Minimal chainable stand-in for TypeORM's SelectQueryBuilder, recording
 * calls so tests can assert on leftJoinAndSelect/andWhere arguments
 * without a real DB.
 */
function createFakeQueryBuilder (result: unknown) {
    const calls: { method: string; args: unknown[] }[] = [];
    const qb: Record<string, (...args: unknown[]) => unknown> = {};
    ['leftJoinAndSelect', 'leftJoin', 'select', 'addSelect', 'where', 'andWhere', 'orderBy', 'setParameter'].forEach((method) => {
        qb[method] = (...args: unknown[]) => { calls.push({ method, args }); return qb; };
    });
    qb.getMany = async () => result;
    qb.getOne = async () => result;
    qb.getRawOne = async () => result;
    qb.getRawMany = async () => result;
    return { qb, calls };
}

function buildRepository (result: unknown) {
    const { qb, calls } = createFakeQueryBuilder(result);
    const createQueryBuilder = jest.fn(() => qb);
    const fakeRepository = { createQueryBuilder } as unknown as Repository<TaskProject>;
    return { repository: new TaskProjectRepository(fakeRepository), calls, createQueryBuilder };
}

const hasCompanyFilter = (calls: { method: string; args: unknown[] }[]) =>
    calls.some((c) => (c.method === 'andWhere' || c.method === 'where') && String(c.args[0]).includes('companyId'));
const hasMembershipExists = (calls: { method: string; args: unknown[] }[]) =>
    calls.some((c) => c.method === 'andWhere' && typeof c.args[0] === 'function');

describe('TaskProjectRepository', () => {
    let repository: TaskProjectRepository;
    beforeEach(async () => {
        const { unit } = TestBed.create(TaskProjectRepository).compile();
        repository = unit;
    });
    it('should be defined', () => {
        expect(repository).toBeDefined();
    });
    it('should call getOneWithRelations', async () => {
        const mockResponse: Partial<CreateTaskProjectDto> = mockedTaskProject;
        jest.spyOn(repository, 'getOneWithRelations').mockResolvedValue(mockedTaskProject as unknown as TaskProject);
        const result = await repository.getOneWithRelations(1);
        expect(repository.getOneWithRelations).toHaveBeenCalled();
        expect(result).toEqual(mockResponse);
    });
    it('should call findByPhaseId', async () => {
        jest.spyOn(repository, 'findByPhaseId').mockResolvedValue(mockedTaskProject as unknown as TaskProject);
        const result = await repository.findByPhaseId(5);
        expect(repository.findByPhaseId).toHaveBeenCalledWith(5);
        expect(result).toEqual(mockedTaskProject);
    });
    it('findAllWithPhases answers each Project with its key and ordered phases', async () => {
        const { repository: testRepository } = buildRepository([
            { id: 1, name: 'Website', key: 'WEB', projectPhasesRelations: [{ phase: { id: 5, name: 'ToDo' } }] },
        ]);
        await expect(testRepository.findAllWithPhases([1])).resolves.toEqual([
            { id: 1, name: 'Website', key: 'WEB', phases: [{ id: 5, name: 'ToDo' }] },
        ]);
    });

    describe('excludes inactive/fired users from embedded permission/assignee lists', () => {
        it('getForCaller scopes the taskProjectPermission.user join to active users', async () => {
            const { repository: testRepository, calls } = buildRepository([]);

            await testRepository.getForCaller(userCaller);

            const userJoin = calls.find((c) => c.method === 'leftJoinAndSelect' && c.args[1] === 'user');
            expect(userJoin.args[2]).toBe(activeUserCondition('user'));
        });

        it('getOneWithRelations scopes both the permission and assignee user joins to active users', async () => {
            const { qb, calls } = createFakeQueryBuilder(mockedTaskProject);
            const fakeRepository = { createQueryBuilder: () => qb } as unknown as Repository<TaskProject>;
            const testRepository = new TaskProjectRepository(fakeRepository);

            await testRepository.getOneWithRelations(1);

            const userJoin = calls.find((c) => c.method === 'leftJoinAndSelect' && c.args[1] === 'user');
            const assignmentUserJoin = calls.find((c) => c.method === 'leftJoinAndSelect' && c.args[1] === 'assignmentUser');
            expect(userJoin.args[2]).toBe(activeUserCondition('user'));
            expect(assignmentUserJoin.args[2]).toBe(activeUserCondition('assignmentUser'));
        });
    });

    describe('binds company/user scope as query parameters instead of interpolating them (injection-safe)', () => {
        it('getForCaller parameterizes companyId and userId', async () => {
            const { repository: testRepository, calls } = buildRepository([]);

            await testRepository.getForCaller(userCaller);

            const companyClause = calls.find(
                (c) => c.method === 'andWhere' && String(c.args[0]).includes('companyId'),
            );
            expect(companyClause).toBeDefined();
            expect(String(companyClause.args[0])).toContain(':companyId');
            expect(companyClause.args[1]).toEqual({ companyId: userCaller.companyId });
            // userId is used inside an EXISTS sub-query, bound via setParameter on the main builder.
            const userParam = calls.find((c) => c.method === 'setParameter' && c.args[0] === 'userId');
            expect(userParam).toBeDefined();
            expect(userParam.args[1]).toBe(userCaller.id);
        });
    });

    describe('getOneWithRelations', () => {
        it('loads by id only (the guard has already authorized the caller)', async () => {
            const { repository: testRepository, calls } = buildRepository(mockedTaskProject);

            await testRepository.getOneWithRelations(1);

            expect(hasCompanyFilter(calls)).toBe(false);
            expect(hasMembershipExists(calls)).toBe(false);
            const idClause = calls.find((c) => c.method === 'where');
            expect(idClause.args).toEqual(['taskProject.id = :id', { id: 1 }]);
        });
    });

    describe('getForCaller', () => {
        it('non-admin: own company and membership required', async () => {
            const { repository: testRepository, calls } = buildRepository([]);
            await testRepository.getForCaller(userCaller);
            expect(hasCompanyFilter(calls)).toBe(true);
            expect(hasMembershipExists(calls)).toBe(true);
        });

        it('company admin: all projects of the company, no membership required', async () => {
            const { repository: testRepository, calls } = buildRepository([]);
            await testRepository.getForCaller(adminCaller);
            const companyClause = calls.find((c) => c.method === 'andWhere' && String(c.args[0]).includes('companyId'));
            expect(companyClause.args[1]).toEqual({ companyId: adminCaller.companyId });
            expect(hasMembershipExists(calls)).toBe(false);
        });

        it('superadmin: every project of every company', async () => {
            const { repository: testRepository, calls } = buildRepository([]);
            await testRepository.getForCaller(superadminCaller);
            expect(hasCompanyFilter(calls)).toBe(false);
            expect(hasMembershipExists(calls)).toBe(false);
        });

        it('caller without a company gets nothing and runs no query', async () => {
            const { repository: testRepository, createQueryBuilder } = buildRepository([{ id: 1 }]);
            await expect(testRepository.getForCaller(noCompanyCaller)).resolves.toEqual([]);
            expect(createQueryBuilder).not.toHaveBeenCalled();
        });
    });

    describe('findAccessInfo', () => {
        it('returns null when the project does not exist', async () => {
            const { repository: testRepository } = buildRepository([]);
            await expect(testRepository.findAccessInfo(1, 7)).resolves.toBeNull();
        });

        it('scopes the membership join to the given user and filters by project id', async () => {
            const { repository: testRepository, calls } = buildRepository([{ companyId: 4, membershipId: null, permission: null }]);
            await testRepository.findAccessInfo(1, 7);
            const join = calls.find((c) => c.method === 'leftJoin');
            expect(String(join.args[2])).toContain(':userId');
            expect(join.args[3]).toEqual({ userId: 7 });
            const idClause = calls.find((c) => c.method === 'where');
            expect(idClause.args[1]).toEqual({ projectId: 1 });
        });

        it('non-member', async () => {
            const { repository: testRepository } = buildRepository([{ companyId: 4, membershipId: null, permission: null }]);
            await expect(testRepository.findAccessInfo(1, 7)).resolves.toEqual({ companyId: 4, isMember: false, level: null });
        });

        it('member with null permission', async () => {
            const { repository: testRepository } = buildRepository([{ companyId: 4, membershipId: 12, permission: null }]);
            await expect(testRepository.findAccessInfo(1, 7)).resolves.toEqual({ companyId: 4, isMember: true, level: null });
        });

        it('member with a level, project without company', async () => {
            const { repository: testRepository } = buildRepository([{ companyId: null, membershipId: 12, permission: 'read' }]);
            await expect(testRepository.findAccessInfo(1, 7)).resolves.toEqual({ companyId: null, isMember: true, level: 'read' });
        });

        describe('duplicate membership rows → highest level, in any row order', () => {
            const row = (membershipId: number, permission: string | null) => ({ companyId: 4, membershipId, permission });

            it.each([
                [[row(1, 'read'), row(2, 'admin'), row(3, null)], 'admin'],
                [[row(2, 'admin'), row(1, 'read'), row(3, null)], 'admin'],
                [[row(3, null), row(1, 'read')], null],
                [[row(1, 'read'), row(3, null)], null],
                [[row(3, null), row(4, 'write')], 'write'],
                [[row(4, 'write'), row(3, null)], 'write'],
                [[row(1, 'read'), row(5, 'read')], 'read'],
            ])('%j → %s', async (rows, expected) => {
                const { repository: testRepository } = buildRepository(rows);
                await expect(testRepository.findAccessInfo(1, 7)).resolves.toEqual({ companyId: 4, isMember: true, level: expected });
            });
        });
    });

    describe('loadWriteContext', () => {
        function buildWithManager (rows: { users?: unknown[]; permissions?: unknown[]; relations?: unknown[]; phases?: unknown[] }) {
            const find = jest.fn(async (entity: unknown) => {
                if (entity === Users) {return rows.users ?? [];}
                if (entity === TaskProjectPermission) {return rows.permissions ?? [];}
                if (entity === ProjectPhasesRelation) {return rows.relations ?? [];}
                if (entity === TaskPhase) {return rows.phases ?? [];}
                return [];
            });
            const fakeRepository = { manager: { find } } as unknown as Repository<TaskProject>;
            return { repository: new TaskProjectRepository(fakeRepository), find };
        }
        const whereOf = (find: jest.Mock, entity: unknown) =>
            (find.mock.calls.find((c) => c[0] === entity)[1] as { where: Record<string, unknown> }).where;

        it('create (no project): only looks up company users, scoped to the company', async () => {
            const { repository: testRepository, find } = buildWithManager({ users: [{ id: 7 }] });
            const ctx = await testRepository.loadWriteContext(null, 4, [7, 99]);
            expect(ctx).toEqual({
                projectId: null,
                companyUserIds: new Set([7]),
                ownPermissionIds: new Set(),
                ownRelationPhaseIds: new Map(),
                linkedPhaseIds: new Set(),
                storedPermissions: new Map(),
                storedPhases: new Map(),
            });
            expect(whereOf(find, Users).companyId).toBe(4);
            expect(find).toHaveBeenCalledTimes(1);
        });

        it('update: loads the project\'s permission rows and phase links', async () => {
            const { repository: testRepository, find } = buildWithManager({
                users: [{ id: 7 }, { id: 8 }],
                permissions: [{ id: 10, userId: 7, permission: 'admin' }, { id: 11, userId: 8, permission: null }],
                relations: [{ id: 20, phaseId: 30 }, { id: 21, phaseId: 31 }, { id: 22, phaseId: null }],
                phases: [{ id: 30, name: 'ToDo', isMuted: false }, { id: 31, name: null, isMuted: true }],
            });
            const ctx = await testRepository.loadWriteContext(1, 4, [7, 8]);
            expect(ctx).toEqual({
                projectId: 1,
                companyUserIds: new Set([7, 8]),
                ownPermissionIds: new Set([10, 11]),
                ownRelationPhaseIds: new Map([[20, 30], [21, 31], [22, null]]),
                linkedPhaseIds: new Set([30, 31]),
                storedPermissions: new Map([[10, { userId: 7, permission: 'admin' }], [11, { userId: 8, permission: null }]]),
                storedPhases: new Map([[30, { name: 'ToDo', isMuted: false }], [31, { name: null, isMuted: true }]]),
            });
            expect(whereOf(find, TaskProjectPermission)).toEqual({ projectId: 1 });
            expect(whereOf(find, ProjectPhasesRelation)).toEqual({ projectId: 1 });
        });

        it('no user lookup without referenced users or without a company', async () => {
            const { repository: testRepository, find } = buildWithManager({ users: [{ id: 7 }] });
            expect((await testRepository.loadWriteContext(null, 4, [])).companyUserIds).toEqual(new Set());
            expect((await testRepository.loadWriteContext(null, null, [7])).companyUserIds).toEqual(new Set());
            expect(find).not.toHaveBeenCalled();
        });
    });

    describe('findAccessibleProjectIds', () => {
        it('non-admin: member projects of own company', async () => {
            const { repository: testRepository, calls } = buildRepository([{ id: '3' }, { id: 5 }]);
            await expect(testRepository.findAccessibleProjectIds(userCaller)).resolves.toEqual([3, 5]);
            expect(hasCompanyFilter(calls)).toBe(true);
            expect(hasMembershipExists(calls)).toBe(true);
        });

        it('company admin: every project of own company', async () => {
            const { repository: testRepository, calls } = buildRepository([{ id: 3 }]);
            await expect(testRepository.findAccessibleProjectIds(adminCaller)).resolves.toEqual([3]);
            expect(hasCompanyFilter(calls)).toBe(true);
            expect(hasMembershipExists(calls)).toBe(false);
        });

        it('superadmin: every project', async () => {
            const { repository: testRepository, calls } = buildRepository([{ id: 3 }, { id: 8 }]);
            await expect(testRepository.findAccessibleProjectIds(superadminCaller)).resolves.toEqual([3, 8]);
            expect(hasCompanyFilter(calls)).toBe(false);
            expect(hasMembershipExists(calls)).toBe(false);
        });

        it('caller without a company: nothing', async () => {
            const { repository: testRepository, createQueryBuilder } = buildRepository([{ id: 3 }]);
            await expect(testRepository.findAccessibleProjectIds(noCompanyCaller)).resolves.toEqual([]);
            expect(createQueryBuilder).not.toHaveBeenCalled();
        });
    });

    describe('Project keys', () => {
        type Row = { id: number; companyId: number | null; key: string; previousKey: string | null };
        const rows: Row[] = [
            { id: 1, companyId: 4, key: 'WEB', previousKey: null },
            { id: 2, companyId: 5, key: 'APP', previousKey: 'PRJ' },
        ];
        // Applies the equality / Not / In / IsNull `where` shapes the repository sends.
        const matches = (row: Row, where: Record<string, unknown>) => Object.entries(where).every(([field, condition]) => {
            const value = row[field as keyof Row];
            if (condition instanceof FindOperator) {
                if (condition.type === 'not') {
                    return value !== condition.value;
                }
                if (condition.type === 'in') {
                    return (condition.value as unknown[]).includes(value);
                }
                if (condition.type === 'isNull') {
                    return value === null;
                }
                throw new Error(`Unsupported FindOperator in test fake: ${condition.type}`);
            }
            return value === condition;
        });
        const keyRepository = () => new TaskProjectRepository({
            exists: jest.fn(async ({ where }) => rows.some((row) => [].concat(where).some((clause) => matches(row, clause)))),
            find: jest.fn(async ({ where }) => rows.filter((row) => matches(row, where))),
        } as unknown as Repository<TaskProject>);

        it('a key is taken only within its own Company', async () => {
            await expect(keyRepository().isKeyTaken(4, 'WEB', null)).resolves.toBe(true);
            await expect(keyRepository().isKeyTaken(5, 'WEB', null)).resolves.toBe(false);
        });

        it('a Project does not collide with its own key', async () => {
            await expect(keyRepository().isKeyTaken(4, 'WEB', 1)).resolves.toBe(false);
            await expect(keyRepository().isKeyTaken(4, 'WEB', 3)).resolves.toBe(true);
        });

        it('a corrected-away key stays taken in its Company, so it is never reissued', async () => {
            await expect(keyRepository().isKeyTaken(5, 'PRJ', null)).resolves.toBe(true);
            await expect(keyRepository().isKeyTaken(5, 'PRJ', 3)).resolves.toBe(true);
            await expect(keyRepository().isKeyTaken(4, 'PRJ', null)).resolves.toBe(false);
        });

        it('findKeys maps Project ids to their keys', async () => {
            await expect(keyRepository().findKeys([1, 2, 1])).resolves.toEqual(new Map([[1, 'WEB'], [2, 'APP']]));
            await expect(keyRepository().findKeys([1])).resolves.toEqual(new Map([[1, 'WEB']]));
            await expect(keyRepository().findKeys([])).resolves.toEqual(new Map());
        });
    });
});
