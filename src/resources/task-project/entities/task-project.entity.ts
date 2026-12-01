import { Check, Column, Entity, Index, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { TaskProjectPermission } from './task-project-permission.entity';
import { Tasks } from '../../tasks/entities/task.entity';
import { ProjectPhasesRelation } from './project-phases-relation.entity';
import { TaskPhase } from '../../task-phase/entities/task-phase.entity';

// A Project key is unique within its Company (see migrations/add-project-and-task-keys).
@Index("taskProject_companyId_key_uq", ["companyId", "key"], { unique: true })
// A corrected generated key stays reserved in its Company (it keeps resolving as an alias).
@Index("taskProject_companyId_previousKey_uq", ["companyId", "previousKey"], { unique: true, where: '"previousKey" IS NOT NULL' })
@Check("CHK_taskProject_key_format", `"key" ~ '^[A-Z]{2,6}$'`)
@Entity("taskProject")
export class TaskProject {
  @PrimaryGeneratedColumn({ type: "int", name: "id" })
      id: number;

  @Column("int", { name: "companyId", nullable: true })
      companyId: number | null;

  @Column("varchar", { name: "name", nullable: true, length: 250 })
      name: string | null;

  /** Project key: 2-6 uppercase Latin letters, unique within the Company. */
  @Column("varchar", { name: "key", length: 6 })
      key: string;

  /**
   * The generated key a Company admin corrected (set by that one-time
   * correction, null otherwise). Its Task keys keep resolving and it is
   * never given to another Project of the Company.
   */
  @Column("varchar", { name: "previousKey", length: 6, nullable: true })
      previousKey: string | null;

  /** True only for a generated key not yet corrected; a Company admin may change it exactly once. */
  @Column("boolean", { name: "keyChangeable", default: false })
      keyChangeable: boolean;

  /**
   * Highest task number handed out in this Project. Only ever incremented
   * (atomically, inside the task's insert transaction), so a number is
   * never reused, even after a delete. Not selected by default, so a
   * Project save never writes back a stale value.
   */
  @Column("int", { name: "lastTaskNumber", default: 0, select: false })
      lastTaskNumber: number;

  @Column("varchar", { name: "logo", nullable: true, length: 250 })
      logo: string | null;

  @Column("varchar", { name: "description", nullable: true, length: 250 })
      description: string | null;

  @Column("varchar", { name: "slackChannel", nullable: true, length: 200 })
      slackChannel: string | null;

  @Column("int", { name: "isPrivate", nullable: true, default: () => "'0'" })
      isPrivate: number | null;

  @Column("timestamp", { name: "createdAt", nullable: true })
      createdAt: Date | null;

  @Column("timestamp", { name: "deletedAt", nullable: true })
      deletedAt: Date | null;

  @OneToMany(
      () => ProjectPhasesRelation,
      (projectPhasesRelation) => projectPhasesRelation.project, { cascade: true }
  )
      projectPhasesRelations: ProjectPhasesRelation[];

  @OneToMany(
      () => TaskProjectPermission,
      (taskProjectPermission) => taskProjectPermission.project,  { cascade: true }
  )
      taskProjectPermissions: TaskProjectPermission[];

  @OneToMany(() => Tasks, (tasks) => tasks.project, { cascade: ['remove', 'soft-remove'] })
      tasks: Tasks[];
  //phases
  @OneToMany(() => TaskPhase, (taskPhase) => taskPhase.taskProject, { cascade: true })
      phases: TaskPhase[];
}
