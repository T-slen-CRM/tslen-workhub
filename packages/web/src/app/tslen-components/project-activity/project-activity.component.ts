import { Component, effect, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { ConfigurationService } from '../../services/ConfigurationService';
import { HelpersModule } from '../../helpers/helpers.module';
import { getAvatarColor, getInitials } from '../task-history/task-history.util';

export interface IProjectActivityEntry {
    id: string;
    createdAt: string;
    entityName: 'Tasks' | 'TaskComment' | 'TaskPhase' | 'ProjectPhasesRelation' | string;
    entityId: number | string;
    taskId: number | null;
    action: 'insert' | 'update' | 'delete';
    fields: { field: string; from?: unknown; fromLabel?: string | null; to?: unknown; toLabel?: string | null }[];
    user: { id: number; firstName: string; lastName: string } | null;
    agent: { id: number; name: string } | null;
}

const DAY_MS = 86_400_000;
// Same bookkeeping columns the task history hides (task-history.util.ts).
const HIDDEN_FIELDS = new Set(['updatedAt', 'createdAt', 'orderId', 'id']);

/**
 * A Project's Activity: what changed in its tasks, comments and phases,
 * newest first, filterable by period and by task. Agent changes read
 * "<token name> (for <owner>)".
 */
@Component({
    selector: 'app-project-activity',
    standalone: true,
    imports: [DatePipe, MatFormFieldModule, MatSelectModule, TranslateModule, HelpersModule],
    templateUrl: './project-activity.component.html',
    styleUrls: ['./project-activity.component.scss'],
})
export class ProjectActivityComponent {
    private readonly http = inject(HttpClient);
    private readonly config = inject(ConfigurationService);
    private readonly translate = inject(TranslateService);

    readonly projectId = input.required<number>();
    readonly tasks = input<{ id: number; title: string }[]>([]);

    readonly days = signal(7);
    readonly taskId = signal<number | null>(null);
    readonly entries = signal<IProjectActivityEntry[]>([]);
    readonly loading = signal(false);

    protected readonly periods = [
        { days: 1, label: 'project_activity.last_day' },
        { days: 7, label: 'project_activity.last_week' },
        { days: 30, label: 'project_activity.last_month' },
    ];

    private request?: Subscription;

    constructor () {
        // Runs after inputs are bound, and again whenever a filter changes.
        effect(() => this.load(this.projectId(), this.days(), this.taskId()));
    }

    private load (projectId: number, days: number, taskId: number | null): void {
        this.request?.unsubscribe();
        let params = new HttpParams().set('since', new Date(Date.now() - days * DAY_MS).toISOString());
        if (taskId !== null) {
            params = params.set('taskId', String(taskId));
        }
        this.loading.set(true);
        this.request = this.http
            .get<IProjectActivityEntry[]>(`${this.config.getApiHost()}/task-project/${projectId}/activity`, { params })
            .subscribe({
                next: (entries) => {
                    this.entries.set(entries ?? []);
                    this.loading.set(false);
                },
                error: () => {
                    this.entries.set([]);
                    this.loading.set(false);
                },
            });
    }

    actorLabel (entry: IProjectActivityEntry): string {
        if (!entry.user) {
            return this.translate.instant('task_history.system');
        }
        const owner = `${entry.user.firstName} ${entry.user.lastName}`;
        return entry.agent ? this.translate.instant('task_history.agent_for', { agent: entry.agent.name, owner }) : owner;
    }

    /** A task no longer on the board (deleted) is named by the title recorded with the change. */
    taskTitle (taskId: number | null, entry?: IProjectActivityEntry): string {
        if (taskId === null) {
            return '';
        }
        const onBoard = this.tasks().find((task) => task.id === taskId)?.title;
        if (onBoard) {
            return onBoard;
        }
        const recorded = entry?.entityName === 'Tasks' ? entry.fields.find((field) => field.field === 'title') : undefined;
        const title = recorded?.to ?? recorded?.from;
        return typeof title === 'string' && title ? title : `#${taskId}`;
    }

    visibleFields (entry: IProjectActivityEntry): IProjectActivityEntry['fields'] {
        return entry.fields.filter((field) => !HIDDEN_FIELDS.has(field.field));
    }

    formatValue (raw: unknown, label: string | null | undefined): string {
        if (label) {
            return label;
        }
        if (raw === null || raw === undefined || raw === '') {
            return '—';
        }
        return typeof raw === 'object' ? JSON.stringify(raw) : String(raw);
    }

    initials (entry: IProjectActivityEntry): string {
        return getInitials(entry.user);
    }

    color (entry: IProjectActivityEntry): string {
        return getAvatarColor(entry.user ? String(entry.user.id) : 'system');
    }
}
