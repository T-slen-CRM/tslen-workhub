import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { of, Subject, throwError } from 'rxjs';
import { TranslateModule } from '@ngx-translate/core';
import { By } from '@angular/platform-browser';
import { CdkDropList } from '@angular/cdk/drag-drop';

import { TasksListComponent } from './tasks-list.component';
import { DataService } from '../../services/data.service';
import { TaskWebSocketService } from './taskWebSocket.service';
import { AuthenticationService } from '../../services/auth.service';
import { TasksListService } from './service/tasks-list.service';
import { ITask, ITaskProject } from '../../interfaces/tasks';

describe('TasksListComponent', () => {
    let component: TasksListComponent;
    let fixture: ComponentFixture<TasksListComponent>;
    let taskWebSocketServiceSpy: jasmine.SpyObj<TaskWebSocketService>;
    let dataServiceSpy: jasmine.SpyObj<DataService>;
    let routerSpy: jasmine.SpyObj<Router>;
    let dialogSpy: jasmine.SpyObj<MatDialog>;

    beforeEach(async () => {
        taskWebSocketServiceSpy = jasmine.createSpyObj('TaskWebSocketService', ['sendMessage', 'getMessages']);
        taskWebSocketServiceSpy.getMessages.and.returnValue(new Subject<{ user: string; message: string }>().asObservable());
        dataServiceSpy = jasmine.createSpyObj('DataService', ['postData', 'getObservableData']);
        routerSpy = jasmine.createSpyObj('Router', ['navigate', 'navigateByUrl'], { url: '/pages/tasks-list/1;title=Test%20Project' });
        routerSpy.navigate.and.returnValue(Promise.resolve(true));
        routerSpy.navigateByUrl.and.returnValue(Promise.resolve(true));
        dialogSpy = jasmine.createSpyObj('MatDialog', ['open']);

        await TestBed.configureTestingModule({
            imports: [TasksListComponent, TranslateModule.forRoot()],
            providers: [
                { provide: DataService, useValue: dataServiceSpy },
                { provide: Router, useValue: routerSpy },
                { provide: MatDialog, useValue: dialogSpy },
                { provide: ActivatedRoute, useValue: { params: of({}) } },
                { provide: TaskWebSocketService, useValue: taskWebSocketServiceSpy },
                {
                    provide: AuthenticationService,
                    useValue: { authDataSignal: () => ({ id: 42 }) },
                },
                { provide: TasksListService, useValue: {} },
            ],
        }).compileComponents();

        fixture = TestBed.createComponent(TasksListComponent);
        component = fixture.componentInstance;
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    it('gives the Activity tab the board\'s current tasks, not the ones loaded first', () => {
        component.phases = [
            { id: 1, tasks: [{ id: 7, title: 'Renamed' }] },
            { id: 2, tasks: [{ id: 9, title: 'Created later' }] },
        ] as never;

        expect(component.activityTasks()).toEqual([{ id: 7, title: 'Renamed' }, { id: 9, title: 'Created later' }]);
    });

    it('opens on the Board tab and switches to the Project\'s Activity tab', () => {
        expect(component.activeTab()).toBe('board');

        component.activeTab.set('activity');

        expect(component.activeTab()).toBe('activity');
    });

    it('stamps the current user id as actorUserId when saving a new task', () => {
        const task = { id: undefined, title: 'New task' } as ITask;

        component.saveTask(task);

        expect(taskWebSocketServiceSpy.sendMessage).toHaveBeenCalledWith('create', jasmine.objectContaining({ actorUserId: 42 }));
    });

    it('stamps the current user id as actorUserId when updating a task', () => {
        const task = { id: 7, title: 'Existing task' } as ITask;

        component.updateTask(task);

        expect(taskWebSocketServiceSpy.sendMessage).toHaveBeenCalledWith('update', jasmine.objectContaining({ actorUserId: 42 }));
    });

    it('checkInterval returns an empty string for a falsy date instead of computing from the Unix epoch', () => {
        expect(component.checkInterval(null as unknown as Date, 'updated')).toBe('');
        expect(component.checkInterval(undefined as unknown as Date, 'updated')).toBe('');
    });

    it('checkInterval still reports a real date normally', () => {
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);

        expect(component.checkInterval(yesterday, 'updated')).toBe('Updated 1 days ago');
    });

    it('addTooltipToTask leaves viewDateUpdate/tooltipUpdate empty for a task that has never been updated', () => {
        const tasks = [
            {
                tasks: [
                    { createdAt: new Date(), updatedAt: null } as unknown as ITask,
                ],
            },
        ] as never;

        const [result] = component.addTooltipToTask(tasks);

        expect(result.tasks[0].viewDateUpdate).toBe('');
        expect(result.tasks[0].tooltipUpdate).toBe('');
        expect(result.tasks[0].viewDateCreate).not.toBe('');
    });

    it('sets isLoadingProject while the project fetch is in flight and clears it once it settles', () => {
        const subject = new Subject<ITaskProject>();
        dataServiceSpy.getObservableData.and.returnValue(subject.asObservable());

        component.ngOnInit();
        expect(component.isLoadingProject()).toBe(true);

        subject.next({ projectPhasesRelations: [], taskProjectPermissions: [] } as unknown as ITaskProject);
        subject.complete();

        expect(component.isLoadingProject()).toBe(false);
    });
    describe('Task keys', () => {
        const project = {
            id: 1,
            name: 'Test Project',
            key: 'WEB',
            taskProjectPermissions: [],
            projectPhasesRelations: [{
                id: 20,
                phase: {
                    id: 30,
                    name: 'ToDo',
                    tasks: [
                        { id: 5, title: 'Fix login', number: 42, orderId: 0, taskUserAssignmentRelations: [] },
                        { id: 6, title: 'Write docs', number: 43, orderId: 1, taskUserAssignmentRelations: [] },
                    ],
                },
            }],
        } as unknown as ITaskProject;
        let openSpy: jasmine.Spy;

        beforeEach(() => {
            dataServiceSpy.getObservableData.and.callFake((path: string) =>
                path === '/task-project/1' ? of(project) : throwError(() => ({ status: 404 })));
            // The component's own imports provide MatDialog, so the open call is spied on the instance.
            openSpy = spyOn(component.dialog, 'open').and.returnValue({ afterClosed: () => of(undefined) } as never);
            fixture.detectChanges();
        });

        it('shows the Task key on every card', () => {
            const keys = Array.from(fixture.nativeElement.querySelectorAll('.task-key')).map((el: Element) => el.textContent.trim());
            expect(keys).toEqual(['WEB-42', 'WEB-43']);
        });

        it('taskKey is null for a task without a number', () => {
            expect(component.taskKey({ id: 9, number: null } as ITask)).toBeNull();
        });

        it('filters the cards by Task key, ignoring case', () => {
            component.searchQuery.set('web-43');
            expect(component.matchesSearch(component.phases[0].tasks[0])).toBeFalse();
            expect(component.matchesSearch(component.phases[0].tasks[1])).toBeTrue();
        });

        it('filters the cards by title too, and shows all of them for an empty query', () => {
            component.searchQuery.set('login');
            expect(component.phases[0].tasks.map((task) => component.matchesSearch(task))).toEqual([true, false]);
            component.searchQuery.set('');
            expect(component.phases[0].tasks.map((task) => component.matchesSearch(task))).toEqual([true, true]);
        });

        it('disables dragging while a search hides cards, so a drop never renumbers hidden ones', () => {
            const lists = () => fixture.debugElement.queryAll(By.directive(CdkDropList)).map((el) => el.injector.get(CdkDropList));
            expect(lists().length).toBeGreaterThan(0);
            expect(lists().every((list) => !list.disabled)).toBeTrue();

            component.searchQuery.set('web-42');
            fixture.detectChanges();
            expect(lists().every((list) => list.disabled)).toBeTrue();

            component.searchQuery.set('  ');
            fixture.detectChanges();
            expect(lists().every((list) => !list.disabled)).toBeTrue();
        });

        it('opens a task of this board when its key is searched', () => {
            component.searchQuery.set('WEB-42');
            void component.openSearchedKey();

            expect(openSpy).toHaveBeenCalledWith(jasmine.anything(), jasmine.objectContaining({
                data: jasmine.objectContaining({ task: jasmine.objectContaining({ id: 5 }), taskKey: 'WEB-42' }),
            }));
        });

        it('looks up a key that is not on this board and goes to the task\'s board', async () => {
            dataServiceSpy.getObservableData.and.returnValue(of({ id: 77, key: 'APP-3', projectId: 2, projectName: 'App' }));
            component.searchQuery.set('app-3');

            await component.openSearchedKey();

            expect(dataServiceSpy.getObservableData).toHaveBeenCalledWith('/tasks/key/APP-3');
            expect(routerSpy.navigate).toHaveBeenCalledWith(['/pages/tasks-list/2', { title: 'App', task: 77 }]);
        });

        it('says so when no task has the searched key', async () => {
            component.searchQuery.set('APP-404');

            await component.openSearchedKey();

            expect(component.searchNotFound()).toBeTrue();
            expect(routerSpy.navigate).not.toHaveBeenCalled();
        });
    });
});
