import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Tasks } from './task.entity';
import { TaskProject } from '../../task-project/entities/task-project.entity';

/**
 * An old Task key of a task that moved to another Project (ADR 0005): the
 * old (projectId, number) keeps leading to the task and is never reissued,
 * since the Project's counter only goes up.
 */
@Index("taskKeyAlias_projectId_number_uq", ["projectId", "number"], { unique: true })
@Index("taskKeyAlias_taskId_idx", ["taskId"])
@Entity("taskKeyAlias")
export class TaskKeyAlias {
  @PrimaryGeneratedColumn({ type: "int", name: "id", primaryKeyConstraintName: "PK_taskKeyAlias_id" })
      id: number;

  @Column("int", { name: "taskId" })
      taskId: number;

  @Column("int", { name: "projectId" })
      projectId: number;

  @Column("int", { name: "number" })
      number: number;

  @ManyToOne(() => Tasks, { onDelete: "CASCADE" })
  @JoinColumn({ name: "taskId", referencedColumnName: "id", foreignKeyConstraintName: "FK_taskKeyAlias_taskId" })
      task: Tasks;

  @ManyToOne(() => TaskProject, { onDelete: "CASCADE" })
  @JoinColumn({ name: "projectId", referencedColumnName: "id", foreignKeyConstraintName: "FK_taskKeyAlias_projectId" })
      project: TaskProject;

  @CreateDateColumn({ type: "timestamp", name: "createdAt" })
      createdAt: Date;
}
