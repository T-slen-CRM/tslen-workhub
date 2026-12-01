import { BaseAbstractRepository } from '../../common/repositories/base/base.abstract.repository';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository, SelectQueryBuilder } from 'typeorm';
import { ProjectPermissionLevel, Role } from '@tslen-workhub/shared';
import { TaskProject } from './entities/task-project.entity';
import { activeUserCondition } from '../users/utils/active-user-condition.util';
import { Caller } from '../../common/access/access.types';
import { isSuperadmin } from '../../common/access/tenant.util';
import { PROJECT_LEVEL_RANK, ProjectAccessInfo } from './project-access';
import { TaskProjectPermission } from './entities/task-project-permission.entity';
import { ProjectPhasesRelation } from './entities/project-phases-relation.entity';
import { TaskPhase } from '../task-phase/entities/task-phase.entity';
import { Users } from '../users/entities/users.entity';
import { TaskProjectWriteContext } from './task-project-write.sanitizer';

export class TaskProjectRepository extends BaseAbstractRepository<TaskProject>{
    constructor (
    @InjectRepository(TaskProject)
    private readonly taskProjectRepository: Repository<TaskProject>
    ) {
        super(taskProjectRepository);
    }
    /**
     * Project list for the caller: superadmin sees every project, a company
     * admin every project of their company, everyone else only the projects
     * of their company they are a member of.
     */
    public async getForCaller (caller: Caller): Promise<TaskProject[]> {
        if (!isSuperadmin(caller) && caller.companyId === null) {
            return [];
        }
        const qb = this.taskProjectRepository.createQueryBuilder('taskProject')
            .leftJoinAndSelect('taskProject.taskProjectPermissions', 'taskProjectPermission')
            .leftJoinAndSelect('taskProjectPermission.user', 'user', activeUserCondition('user'));
        this.scopeToCaller(qb, caller);
        return await qb.getMany();
    }

    /**
     * Whether another Project of the Company (not `exceptProjectId`) already
     * has this key, as its key or as a corrected-away previous key: an old
     * key keeps resolving, so it is never given to a second Project.
     */
    public async isKeyTaken (companyId: number | null, key: string, exceptProjectId: number | null): Promise<boolean> {
        const scope = {
            companyId: companyId ?? IsNull(),
            ...(exceptProjectId === null ? {} : { id: Not(exceptProjectId) }),
        };
        return this.taskProjectRepository.exists({ where: [{ ...scope, key }, { ...scope, previousKey: key }] });
    }

    /** Project key per Project id, for building Task keys. */
    public async findKeys (projectIds: number[]): Promise<Map<number, string>> {
        const ids = [...new Set(projectIds)];
        if (ids.length === 0) {
            return new Map();
        }
        const rows = await this.taskProjectRepository.find({
            select: { id: true, key: true },
            where: { id: In(ids) },
            loadEagerRelations: false,
        });
        return new Map(rows.map((row) => [Number(row.id), row.key]));
    }

    /** Ids of the projects `getForCaller` would return. */
    public async findAccessibleProjectIds (caller: Caller): Promise<number[]> {
        if (!isSuperadmin(caller) && caller.companyId === null) {
            return [];
        }
        const qb = this.taskProjectRepository.createQueryBuilder('taskProject')
            .select('taskProject.id', 'id');
        this.scopeToCaller(qb, caller);
        const rows: { id: number | string }[] = await qb.getRawMany();
        return rows.map((row) => Number(row.id));
    }

    /**
     * The project's company plus the user's membership row, in one query.
     * Null when the project does not exist.
     */
    public async findAccessInfo (projectId: number, userId: number): Promise<ProjectAccessInfo | null> {
        const rows: { companyId: number | null; membershipId: number | null; permission: ProjectPermissionLevel | null }[] =
            await this.taskProjectRepository.createQueryBuilder('taskProject')
                .leftJoin(
                    'taskProject.taskProjectPermissions',
                    'membership',
                    'membership.userId = :userId',
                    { userId },
                )
                .select('taskProject.companyId', 'companyId')
                .addSelect('membership.id', 'membershipId')
                .addSelect('membership.permission', 'permission')
                .where('taskProject.id = :projectId', { projectId })
                .getRawMany();
        if (rows.length === 0) {
            return null;
        }
        // Duplicate membership rows: keep the highest level (null ranks as
        // 'write'; on a tie the explicit value wins) so row order never matters.
        const memberships = rows.filter((row) => row.membershipId !== null && row.membershipId !== undefined);
        const rank = (level: ProjectPermissionLevel | null) => PROJECT_LEVEL_RANK[level ?? 'write'];
        const best = memberships.reduce<(typeof rows)[number] | null>((top, row) => {
            if (!top || rank(row.permission) > rank(top.permission)) {
                return row;
            }
            if (rank(row.permission) === rank(top.permission) && top.permission === null) {
                return row;
            }
            return top;
        }, null);
        return {
            companyId: rows[0].companyId ?? null,
            isMember: best !== null,
            level: best?.permission ?? null,
        };
    }

    /**
     * DB facts `sanitizeTaskProjectWrite` checks a create/update body
     * against: which referenced users belong to the company, and (on
     * update) this project's own permission rows and phase links.
     */
    public async loadWriteContext (
        projectId: number | null,
        companyId: number | null,
        userIds: number[],
    ): Promise<TaskProjectWriteContext> {
        const manager = this.taskProjectRepository.manager;
        const companyUsers = userIds.length > 0 && companyId !== null
            ? await manager.find(Users, {
                select: { id: true },
                where: { id: In(userIds), companyId },
                loadEagerRelations: false,
            })
            : [];
        const permissions = projectId !== null
            ? await manager.find(TaskProjectPermission, {
                select: { id: true, userId: true, permission: true },
                where: { projectId },
                loadEagerRelations: false,
            })
            : [];
        const relations = projectId !== null
            ? await manager.find(ProjectPhasesRelation, {
                select: { id: true, phaseId: true },
                where: { projectId },
                loadEagerRelations: false,
            })
            : [];
        const linkedPhaseIds = relations
            .filter((row) => row.phaseId !== null && row.phaseId !== undefined)
            .map((row) => Number(row.phaseId));
        const phases = linkedPhaseIds.length > 0
            ? await manager.find(TaskPhase, {
                select: { id: true, name: true, isMuted: true },
                where: { id: In(linkedPhaseIds) },
                loadEagerRelations: false,
            })
            : [];
        return {
            storedPermissions: new Map(permissions.map((row) => [
                Number(row.id),
                { userId: Number(row.userId), permission: row.permission ?? null },
            ])),
            storedPhases: new Map(phases.map((row) => [
                Number(row.id),
                { name: row.name ?? null, isMuted: Boolean(row.isMuted) },
            ])),
            projectId,
            companyUserIds: new Set(companyUsers.map((user) => Number(user.id))),
            ownPermissionIds: new Set(permissions.map((row) => Number(row.id))),
            ownRelationPhaseIds: new Map(relations.map((row) => [
                Number(row.id),
                row.phaseId === null || row.phaseId === undefined ? null : Number(row.phaseId),
            ])),
            linkedPhaseIds: new Set(relations
                .filter((row) => row.phaseId !== null && row.phaseId !== undefined)
                .map((row) => Number(row.phaseId))),
        };
    }

    private scopeToCaller (qb: SelectQueryBuilder<TaskProject>, caller: Caller): void {
        if (isSuperadmin(caller)) {
            return;
        }
        qb.andWhere('taskProject.companyId = :companyId', { companyId: caller.companyId });
        if (caller.role === Role.Admin) {
            return;
        }
        qb.andWhere((sub) => {
            const subQuery = sub
                .subQuery()
                .select('1')
                .from('taskProjectPermission', 'taskProjectPermission')
                .where('taskProjectPermission.projectId = taskProject.id')
                .andWhere('taskProjectPermission.userId = :userId')
                .getQuery();
            return `EXISTS ${subQuery}`;
        })
            .setParameter('userId', caller.id);
    }

    /** Project with its members, phases and tasks. Authorization is the caller's job (AccessGuard). */
    async getOneWithRelations (id: number): Promise<TaskProject | null> {
        const qb = this.taskProjectRepository.createQueryBuilder('taskProject')
            .leftJoinAndSelect('taskProject.taskProjectPermissions', 'taskProjectPermission')
            .leftJoinAndSelect('taskProjectPermission.user', 'user', activeUserCondition('user'))
            .leftJoinAndSelect('taskProject.projectPhasesRelations', 'projectPhasesRelation')
            .leftJoinAndSelect('projectPhasesRelation.phase', 'phase')
            .leftJoinAndSelect('phase.tasks', 'task', 'task.projectId = taskProject.id')
            .leftJoinAndSelect('task.taskUserAssignmentRelations', 'taskUserAssignmentRelation')
            .leftJoinAndSelect('taskUserAssignmentRelation.user', 'assignmentUser', activeUserCondition('assignmentUser'))
            .leftJoinAndSelect('task.taskAttachments', 'taskAttachments')
            .where('taskProject.id = :id', { id })
            .orderBy('projectPhasesRelation.orderId', 'ASC');
        return await qb.getOne();
    }
    async findByPhaseId (phaseId: number): Promise<TaskProject> {
        return await this.taskProjectRepository.createQueryBuilder('taskProject')
            .innerJoin('taskProject.projectPhasesRelations', 'relation')
            .where('relation.phaseId = :phaseId', { phaseId })
            .getOne();
    }
    /** Projects (with phases) limited to `projectIds`. */
    async findAllWithPhases (projectIds: number[]): Promise<{ id: number; name: string; key: string; phases: { id: number; name: string }[] }[]> {
        if (projectIds.length === 0) {
            return [];
        }
        const projects = await this.taskProjectRepository.createQueryBuilder('taskProject')
            .leftJoinAndSelect('taskProject.projectPhasesRelations', 'relation')
            .leftJoinAndSelect('relation.phase', 'phase')
            .where('taskProject.id IN (:...projectIds)', { projectIds })
            .orderBy('relation.orderId', 'ASC')
            .getMany();

        return projects.map((project) => ({
            id: project.id,
            name: project.name,
            key: project.key,
            phases: (project.projectPhasesRelations || []).map((relation) => ({
                id: relation.phase.id,
                name: relation.phase.name,
            })),
        }));
    }
}
