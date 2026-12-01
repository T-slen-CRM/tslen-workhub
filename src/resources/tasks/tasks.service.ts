import { BadRequestException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { formatTaskKey, MAX_TASK_NUMBER, parseTaskKey, TaskKeyLookup } from '@tslen-workhub/shared';
import { AccessEvaluator } from '../../common/access/access-evaluator.service';
import { BaseAbstractService } from '../../common/services/base/base.abstract.service';
import { TasksRepository } from './tasks.repository';
import { Tasks } from './entities/task.entity';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { UploadAbstractService } from '../../common/services/upload/upload.abstract.service';
import { UsersService } from '../users/users.service';
import { UsersRepository } from '../users/users.repository';
import { Users } from '../users/entities/users.entity';
import { TaskAttachments } from './entities/task-attachments.entity';
import { ErrorExceptionMethod, ErrorService } from '../../common/services/error/error.service';
import { TaskNotificationsService } from './task-notifications.service';
import { TaskPhaseRepository } from '../task-phase/task-phase.repository';
import { TaskProjectRepository } from '../task-project/task-project.repository';
import { Caller } from '../../common/access/access.types';
import { effectiveCaller } from '../../common/access/tenant.util';
import { effectiveProjectLevel } from '../task-project/project-access';
import { referencedTaskWriteIds, sanitizeTaskWrite, TaskProjectFacts, TaskWriteContext } from './task-write.sanitizer';
import { TaskReorderWrite } from './tasks.repository';

@Injectable()
export class TasksService extends BaseAbstractService<Tasks>{
    constructor (
    protected readonly repository: TasksRepository,
    protected readonly errorService: ErrorService,
    private readonly uploadService: UploadAbstractService,
    private readonly usersService: UsersService,
    private readonly usersRepository: UsersRepository,
    private readonly taskNotificationsService: TaskNotificationsService,
    private readonly taskPhaseRepository: TaskPhaseRepository,
    private readonly taskProjectRepository: TaskProjectRepository,
    private readonly accessEvaluator: AccessEvaluator,
    ) {
        super(repository, errorService);
        this.currentRepository = repository;
    }

    /**
     * The body is reduced to the allowlist first (see sanitizeTaskWrite):
     * the caller is the author, and assignees/attachments/phase must belong
     * to the task's project and company. Authorizing the target project
     * itself is the caller's (gateway policy) job.
     */
    async create (data: CreateTaskDto, caller: Caller): Promise<Tasks> {
        const ctx = await this.loadWriteContext(data, caller, null);
        const clean = sanitizeTaskWrite(data as unknown as Record<string, unknown>, 'create', caller, ctx);
        return super.create({ ...clean, createdAt: new Date() } as unknown as CreateTaskDto);
    }

    // `caller` is only optional to stay signature-compatible with the base
    // class; a write without one is refused rather than left unscoped.
    async update (id: number, data: UpdateTaskDto, caller?: Caller): Promise<Tasks> {
        if (!caller) {
            throw new UnauthorizedException();
        }
        const before: Tasks = await this.currentRepository.findOne(id);
        if (!before) {
            throw new NotFoundException();
        }
        const oldAssigneeIds = new Set((before.taskUserAssignmentRelations ?? []).map(r => r.userId));
        const oldPhaseId = before.phaseId ?? null;

        const ctx = await this.loadWriteContext(data, caller, before);
        const { actorUserId, ...clean } = sanitizeTaskWrite(data as unknown as Record<string, unknown>, 'update', caller, ctx);

        const updated = await super.update(id, { ...clean, updatedAt: new Date() } as unknown as UpdateTaskDto) as Tasks;

        const actor = await this.usersRepository.findOne(actorUserId);

        const newAssignees = (updated.taskUserAssignmentRelations ?? [])
            .filter(r => !oldAssigneeIds.has(r.userId))
            .map(r => r.user);
        if (newAssignees.length > 0) {
            await this.taskNotificationsService.notifyAssigned(updated, newAssignees, actor);
        }

        if (clean.phaseId !== undefined && clean.phaseId !== null && clean.phaseId !== oldPhaseId) {
            const recipients = await this.collectTaskRecipients(updated);
            const [fromPhase, toPhase] = await Promise.all([
                oldPhaseId ? this.taskPhaseRepository.findOne(oldPhaseId) : null,
                this.taskPhaseRepository.findOne(clean.phaseId),
            ]);
            await this.taskNotificationsService.notifyPhaseMoved(
                updated,
                fromPhase?.name ?? 'a previous phase',
                toPhase?.name ?? 'a new phase',
                recipients,
                actor,
            );
        }

        return updated;
    }

    async collectTaskRecipients (task: Tasks): Promise<Users[]> {
        const assignees = (task.taskUserAssignmentRelations ?? []).map(r => r.user);
        const authorId = task.createdBy ? Number(task.createdBy) : null;
        if (authorId && !assignees.some(u => u.id === authorId)) {
            const author = await this.usersRepository.findOne(authorId);
            if (author) {
                assignees.push(author);
            }
        }
        return assignees;
    }

    /**
     * The id of the task a reference names, once the caller may read it:
     * a numeric id, or a current or old Task key (`WEB-42`) looked up in the
     * caller's own Company only. Unknown, another Company's and unreadable
     * tasks are all 404, so a key never reveals hidden work.
     */
    async resolveReadableTaskId (ref: string, caller: Caller): Promise<number> {
        let id: number | null = null;
        if (/^[1-9][0-9]{0,9}$/.test(ref)) {
            // Larger than a Postgres integer: no such row, and the query would fail.
            id = Number(ref) <= MAX_TASK_NUMBER ? Number(ref) : null;
        } else {
            const parsed = parseTaskKey(ref);
            if (parsed && caller.companyId !== null && caller.companyId !== undefined) {
                id = await this.repository.findIdByKey(caller.companyId, parsed.projectKey, parsed.number);
            }
        }
        if (id === null) {
            throw new NotFoundException();
        }
        try {
            await this.accessEvaluator.authorize(caller, 'task', 'read', id);
        } catch (error) {
            if (error instanceof ForbiddenException) {
                throw new NotFoundException();
            }
            throw error;
        }
        return id;
    }

    /** Where the task with this current or old Task key lives now; 404 as in resolveReadableTaskId. */
    async findByKey (key: string, caller: Caller): Promise<TaskKeyLookup> {
        if (!parseTaskKey(key)) {
            throw new NotFoundException();
        }
        const id = await this.resolveReadableTaskId(key, caller);
        const task: Tasks | null = await this.repository.findOne(id);
        const project = task?.projectId ? await this.taskProjectRepository.findOne(Number(task.projectId)) : null;
        const currentKey = formatTaskKey(project?.key, task?.number);
        if (!task || !project || !currentKey) {
            throw new NotFoundException();
        }
        return { id: Number(task.id), key: currentKey, projectId: Number(project.id), projectName: project.name ?? null };
    }

    /** Tasks of every project the caller can read plus their own projectless tasks. */
    async findAllForCaller (caller: Caller): Promise<Tasks[]> {
        const projectIds = await this.taskProjectRepository.findAccessibleProjectIds(caller);
        return this.repository.findAllForCaller(caller, projectIds);
    }

    /**
     * Each item is sanitized as an update limited to {orderId, phaseId}
     * (R19 against that task's project); every item is checked before
     * anything is written, so one bad item fails the whole batch.
     */
    async multiReordering (items: CreateTaskDto[], caller: Caller): Promise<Tasks[]> {
        if (!Array.isArray(items)) {
            throw new BadRequestException('body must be an array of tasks');
        }
        const writes: TaskReorderWrite[] = [];
        for (const item of items) {
            const id = typeof item === 'object' && item !== null ? Number(item.id) : NaN;
            if (!Number.isInteger(id) || id <= 0) {
                throw new BadRequestException('every task needs a positive integer id');
            }
            const task: Tasks | null = await this.currentRepository.findOne(id);
            if (!task) {
                throw new NotFoundException();
            }
            const body: Record<string, unknown> = {};
            if (item.orderId !== undefined) {
                body.orderId = item.orderId;
            }
            if (item.phaseId !== undefined) {
                body.phaseId = item.phaseId;
            }
            const ctx = await this.loadWriteContext(body, caller, task);
            const { orderId, phaseId } = sanitizeTaskWrite(body, 'update', caller, ctx);
            const write: TaskReorderWrite = { id };
            if (orderId !== undefined) {
                write.orderId = orderId;
            }
            if (phaseId !== undefined) {
                write.phaseId = phaseId;
            }
            writes.push(write);
        }
        return await this.repository.multiReordering(writes);
    }

    /** Loads every DB fact sanitizeTaskWrite checks a body against. */
    private async loadWriteContext (body: unknown, caller: Caller, existing: Tasks | null): Promise<TaskWriteContext> {
        const refs = referencedTaskWriteIds(body);
        const projectIds = new Set<number>();
        if (refs.projectId !== null) {
            projectIds.add(refs.projectId);
        }
        if (existing?.projectId) {
            projectIds.add(Number(existing.projectId));
        }
        const projects = new Map<number, TaskProjectFacts>();
        for (const projectId of projectIds) {
            const info = await this.taskProjectRepository.findAccessInfo(projectId, caller.id);
            if (info) {
                const asCaller = effectiveCaller(caller, info);
                projects.set(projectId, {
                    companyId: info.companyId ?? null,
                    level: asCaller ? effectiveProjectLevel(asCaller, info) : null,
                });
            }
        }

        const phaseId = refs.phaseId ?? (existing?.phaseId ? Number(existing.phaseId) : null);
        const phaseProjectIds = new Map<number, ReadonlySet<number>>();
        if (phaseId !== null) {
            phaseProjectIds.set(phaseId, new Set(await this.taskPhaseRepository.findProjectIds(phaseId)));
        }

        const facts = await this.repository.loadWriteFacts(caller.id, refs.userIds, refs.attachmentIds);

        let callerName: string | null = null;
        if (!existing) {
            const row = await this.usersRepository.findOne(caller.id);
            callerName = row ? `${row.firstName} ${row.lastName}` : null;
        }

        let creatorCompanyId: number | null = null;
        if (existing && !existing.projectId) {
            const creatorId = Number(existing.createdBy);
            if (existing.createdBy && Number.isInteger(creatorId) && creatorId > 0) {
                const creator = await this.usersRepository.findOneByCondition({
                    where: { id: creatorId },
                    select: ['id', 'companyId'],
                } as never);
                creatorCompanyId = creator?.companyId ?? null;
            }
        }

        return {
            existing: existing
                ? {
                    id: Number(existing.id),
                    projectId: existing.projectId ? Number(existing.projectId) : null,
                    phaseId: existing.phaseId ? Number(existing.phaseId) : null,
                    creatorCompanyId,
                    assignmentIds: new Set((existing.taskUserAssignmentRelations ?? []).map((row) => Number(row.id))),
                    assigneeUserIds: new Set((existing.taskUserAssignmentRelations ?? [])
                        .filter((row) => row.userId !== null && row.userId !== undefined)
                        .map((row) => Number(row.userId))),
                    attachmentIds: new Set((existing.taskAttachments ?? []).map((row) => Number(row.id))),
                }
                : null,
            callerName,
            projects,
            phaseProjectIds,
            activeUserCompanyIds: facts.activeUserCompanyIds,
            claimableAttachmentIds: facts.claimableAttachmentIds,
        };
    }
    async deleteAttachment (id: number): Promise<void> {
        await this.repository.deleteAttachment(id);
    }
    public async uploadFiles (caller: Caller, userId: number, files: Express.Multer.File[]): Promise<TaskAttachments[]> {
        try {
            this.usersService.validateUserIdByRole(userId, caller);
            const attachments: TaskAttachments[] = [];
            for (const file of files) {
                if (!file) {
                    const errorMessage = `uploadFiles: ${this.constructor.name}. Message: File is empty`;
                    const throwError = { method: ErrorExceptionMethod.NotFound, message: `File is empty` };
                    await this.errorService.aggregateError(errorMessage, errorMessage, throwError);
                }
                const imageUrl: string[] = await this.uploadService.uploadImage(file, 'taskAttachments/');
                attachments.push(Object.assign(new TaskAttachments({}), {
                    url: imageUrl[0],
                    name: file.filename,
                    extension: file.mimetype,
                    originName: file.originalname,
                    type: file.mimetype,
                    uploadedBy: caller.id
                }));
            }
            // Persist immediately (taskId stays null until the task itself is
            // saved) so the returned rows already have real ids - the
            // frontend's immediate-upload chip list can delete-by-id right
            // away, before the task is ever saved. See TasksRepository.saveAttachments.
            return await this.repository.saveAttachments(attachments);
        } catch (e) {
            const errorMessage = `uploadFiles: ${this.constructor.name}. Message: ${e.message}`;
            const throwError = { method: ErrorExceptionMethod.NotFound, message: `Cannot upload files` };
            await this.errorService.aggregateError(errorMessage, errorMessage, throwError);
        }
    }
}
