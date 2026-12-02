import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { ProjectActivityComponent, IProjectActivityEntry } from './project-activity.component';
import { ConfigurationService } from '../../services/ConfigurationService';

describe('ProjectActivityComponent', () => {
    let fixture: ComponentFixture<ProjectActivityComponent>;
    let component: ProjectActivityComponent;
    let httpMock: HttpTestingController;
    const base = 'http://api.test/api/v1/task-project/3/activity';

    const entry = (overrides: Partial<IProjectActivityEntry> = {}): IProjectActivityEntry => ({
        id: '1:0',
        createdAt: '2026-11-30T10:00:00.000Z',
        entityName: 'Tasks',
        entityId: 7,
        taskId: 7,
        action: 'update',
        fields: [{ field: 'title', from: 'A', to: 'B' }],
        user: { id: 9, firstName: 'Ada', lastName: 'Lovelace' },
        agent: null,
        ...overrides,
    });

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [ProjectActivityComponent, HttpClientTestingModule, NoopAnimationsModule, TranslateModule.forRoot()],
            providers: [{ provide: ConfigurationService, useValue: { getApiHost: () => 'http://api.test/api/v1' } }],
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { task_history: { agent_for: '{{agent}} (for {{owner}})', system: 'System' } });
        translate.use('en');

        fixture = TestBed.createComponent(ProjectActivityComponent);
        component = fixture.componentInstance;
        httpMock = TestBed.inject(HttpTestingController);
        fixture.componentRef.setInput('projectId', 3);
        fixture.componentRef.setInput('tasks', [{ id: 7, title: 'Write docs' }, { id: 8, title: 'Ship it' }]);
    });

    afterEach(() => httpMock.verify());

    function firstRequest () {
        fixture.detectChanges();
        return httpMock.expectOne((req) => req.url === base);
    }

    it('loads the last 7 days of the Project\'s Activity by default', () => {
        const before = Date.now();
        const req = firstRequest();

        const since = new Date(req.request.params.get('since')!).getTime();
        expect(before - since).toBeGreaterThanOrEqual(7 * 86_400_000 - 1000);
        expect(before - since).toBeLessThanOrEqual(7 * 86_400_000 + 1000);
        expect(req.request.params.has('taskId')).toBe(false);
        req.flush([entry()]);

        expect(component.entries().length).toBe(1);
        expect(component.loading()).toBe(false);
    });

    it('reloads with the task filter', () => {
        firstRequest().flush([]);

        component.taskId.set(7);
        fixture.detectChanges();

        const req = httpMock.expectOne((r) => r.url === base);
        expect(req.request.params.get('taskId')).toBe('7');
        req.flush([]);
    });

    it('reloads with a different period', () => {
        firstRequest().flush([]);

        component.days.set(30);
        fixture.detectChanges();

        const req = httpMock.expectOne((r) => r.url === base);
        const since = new Date(req.request.params.get('since')!).getTime();
        expect(Date.now() - since).toBeGreaterThanOrEqual(30 * 86_400_000 - 1000);
        req.flush([]);
    });

    it('labels Agent entries "<token name> (for <owner>)" and names the task', () => {
        firstRequest().flush([entry({ agent: { id: 42, name: 'Claude Code' } })]);
        fixture.detectChanges();

        const text: string = fixture.nativeElement.textContent;
        expect(text).toContain('Claude Code (for Ada Lovelace)');
        expect(text).toContain('Write docs');
    });

    // A deleted task is no longer on the board, so its title comes from the deletion record.
    it('names a deleted task by the title recorded with its deletion', () => {
        firstRequest().flush([entry({
            entityId: 77, taskId: 77, action: 'delete',
            fields: [{ field: 'title', from: 'Old landing page' }, { field: 'projectId', from: 3 }],
        })]);
        fixture.detectChanges();

        const text: string = fixture.nativeElement.textContent;
        expect(text).toContain('Old landing page');
        expect(text).not.toContain('#77');
    });

    it('hides bookkeeping fields like the task\'s board position', () => {
        firstRequest().flush([entry({ fields: [{ field: 'orderId', from: 1, to: 2 }, { field: 'updatedAt', to: 'x' }] })]);
        fixture.detectChanges();

        expect(component.visibleFields(component.entries()[0])).toEqual([]);
    });

    it('shows an empty state when nothing happened', () => {
        firstRequest().flush([]);
        fixture.detectChanges();

        expect(fixture.nativeElement.querySelector('.project-activity-empty')).toBeTruthy();
    });
});
