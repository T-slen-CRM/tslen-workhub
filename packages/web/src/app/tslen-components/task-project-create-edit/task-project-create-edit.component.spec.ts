import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';
import { TranslateModule } from '@ngx-translate/core';

import { TaskProjectCreateEditComponent } from './task-project-create-edit.component';
import { AuthenticationService } from '../../services/auth.service';

describe('TaskProjectCreateEditComponent', () => {
  let component: TaskProjectCreateEditComponent;
  let fixture: ComponentFixture<TaskProjectCreateEditComponent>;
  let dialogRefSpy: jasmine.SpyObj<MatDialogRef<TaskProjectCreateEditComponent>>;

  async function setup(data: unknown = {}, role = 'user') {
    dialogRefSpy = jasmine.createSpyObj('MatDialogRef', ['close']);
    await TestBed.configureTestingModule({
      imports: [TaskProjectCreateEditComponent, TranslateModule.forRoot()],
      providers: [
        { provide: MatDialogRef, useValue: dialogRefSpy },
        { provide: MAT_DIALOG_DATA, useValue: data },
        {
          provide: AuthenticationService,
          useValue: { authDataSignal: () => ({ id: 1, companyId: 2, role }) },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TaskProjectCreateEditComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  const submitted = () => dialogRefSpy.close.calls.mostRecent().args[0].result;

  describe('create', () => {
    beforeEach(async () => {
      await setup();
    });

    // isPrivate is an int (0/1) column on the backend, but the mat-checkbox's
    // change event puts a real boolean into the form control once toggled.
    it('submits isPrivate as 1, not true, once the checkbox has been toggled on', () => {
      component.form.patchValue({ name: 'Project', isPrivate: true });

      component.onSubmit();

      expect(submitted().isPrivate).toBe(1);
    });

    it('submits isPrivate as 0 when left unchecked', () => {
      component.form.patchValue({ name: 'Project' });

      component.onSubmit();

      expect(submitted().isPrivate).toBe(0);
    });

    it('suggests a Project key from the name while the key is untouched', () => {
      component.form.get('name').setValue('Mobile banking app');

      expect(component.form.get('key').value).toBe('MBA');
    });

    it('stops suggesting once the key was typed by hand', () => {
      component.onKeyInput();
      component.form.get('key').setValue('OPS');
      component.form.get('name').setValue('Website');

      expect(component.form.get('key').value).toBe('OPS');
    });

    // The key hint wraps to two lines; a fixed-height subscript let it run
    // over the "Private" checkbox below.
    it('lets the Project key hint take the height it needs', () => {
      const keyField = (fixture.nativeElement as HTMLElement)
        .querySelector('.project-key-input')
        ?.closest('mat-form-field');

      expect(keyField?.querySelector('.mat-mdc-form-field-subscript-dynamic-size')).not.toBeNull();
    });

    it('submits the key upper-cased', () => {
      component.form.patchValue({ name: 'Website', key: 'web' });

      component.onSubmit();

      expect(submitted().key).toBe('WEB');
    });

    it.each(['', 'W', 'WEBSITE', 'W3B'])('does not submit with the key %p', (key) => {
      component.form.patchValue({ name: 'Website' });
      component.form.get('key').setValue(key);

      component.onSubmit();

      expect(component.form.valid).toBeFalse();
      expect(dialogRefSpy.close).not.toHaveBeenCalled();
    });
  });

  describe('edit', () => {
    const project = (keyChangeable: boolean) => ({
      project: { id: 3, name: 'Website', key: 'WEB', keyChangeable, isPrivate: 0, taskProjectPermissions: [] },
    });

    it('keeps a fixed key read-only, even for a Company admin', async () => {
      await setup(project(false), 'admin');

      expect(component.form.get('key').disabled).toBeTrue();
      expect(component.keyEditable()).toBeFalse();
    });

    it('lets a Company admin correct a generated key', async () => {
      await setup(project(true), 'admin');

      expect(component.form.get('key').enabled).toBeTrue();
      component.form.get('key').setValue('site');
      component.onSubmit();

      expect(submitted().key).toBe('SITE');
    });

    it('keeps a generated key read-only for anyone but a Company admin', async () => {
      await setup(project(true), 'manager');

      expect(component.form.get('key').disabled).toBeTrue();
    });

    it('does not overwrite the stored key with a suggestion when the name changes', async () => {
      await setup(project(true), 'admin');

      component.form.get('name').setValue('Shop');

      expect(component.form.get('key').value).toBe('WEB');
    });
  });
});
