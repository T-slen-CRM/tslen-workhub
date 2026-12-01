import { TestBed } from '@angular/core/testing';
import { HttpResponse } from '@angular/common/http';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { ToastrService } from 'ngx-toastr';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { TasksManagerComponent } from './tasks-manager.component';
import { DataService } from '../../services/data.service';
import { MatTableService } from '../../services/matTableService';
import { ITaskProject } from '../../interfaces/tasks';

// ErrorInterceptor rethrows an HTTP error as its message string and only
// toasts 401/403/404/0, so a 400/409 from POST/PATCH /task-project (an
// invalid or taken Project key) must be reported by this page.
describe('TasksManagerComponent', () => {
  const web = { id: 1, name: 'Web', key: 'WEB' } as unknown as ITaskProject;
  let component: TasksManagerComponent;
  let dataService: jasmine.SpyObj<DataService>;
  let toastr: jasmine.SpyObj<ToastrService>;

  beforeEach(async () => {
    dataService = jasmine.createSpyObj('DataService', ['getObservableData', 'postData', 'updateData']);
    dataService.getObservableData.and.returnValue(of([web]));
    toastr = jasmine.createSpyObj('ToastrService', ['error', 'success', 'warning']);

    await TestBed.configureTestingModule({
      imports: [TasksManagerComponent, TranslateModule.forRoot()],
      providers: [
        { provide: DataService, useValue: dataService },
        { provide: MatDialog, useValue: jasmine.createSpyObj('MatDialog', ['open']) },
        { provide: Router, useValue: jasmine.createSpyObj('Router', ['navigate']) },
        { provide: MatTableService, useValue: { changedMembersRow: new Subject() } },
        { provide: ToastrService, useValue: toastr },
      ],
    }).compileComponents();

    component = TestBed.createComponent(TasksManagerComponent).componentInstance;
    component.ngOnInit();
    await firstValueFrom(component.taskProjects$);
  });

  it('tells the user why a new Project was not created', () => {
    dataService.postData.and.returnValue(throwError(() => 'Project key is already used in this Company'));

    component.saveProject({ name: 'Mobile', key: 'WEB' } as unknown as ITaskProject);

    expect(toastr.error).toHaveBeenCalledWith('Project key is already used in this Company');
  });

  it('keeps the Project list and tells the user when an edit is refused', async () => {
    dataService.updateData.and.returnValue(throwError(() => 'Project key is already used in this Company'));

    component.editProject({ ...web, key: 'OPS' } as unknown as ITaskProject);
    const projects = await firstValueFrom(component.taskProjects$);

    expect(projects).toEqual([web]);
    expect(toastr.error).toHaveBeenCalledWith('Project key is already used in this Company');
  });

  it('adds a created Project to the list', async () => {
    const ops = { id: 2, name: 'Ops', key: 'OPS' } as unknown as ITaskProject;
    dataService.postData.and.returnValue(of(new HttpResponse({ body: ops })));

    component.saveProject({ name: 'Ops', key: 'OPS' } as unknown as ITaskProject);

    expect(await firstValueFrom(component.taskProjects$)).toEqual([web, ops]);
    expect(toastr.error).not.toHaveBeenCalled();
  });
});
