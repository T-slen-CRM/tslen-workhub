import {
  Component,
  Inject,
  OnInit,
  ChangeDetectionStrategy,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { normalizeProjectKey, Role, suggestProjectKey } from '@tslen-workhub/shared';

import {
  FormBuilder,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';

import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { ITaskProject } from '../../interfaces/tasks';
import { MatInputModule } from '@angular/material/input';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { ImageSelectionComponent } from '../image-selection/image-selection.component';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { AuthData, AuthenticationService } from '../../services/auth.service';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-task-project-create-edit',
  imports: [
    MatDialogModule,
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatCheckboxModule,
    MatButtonModule,
    FormsModule,
    ImageSelectionComponent,
    MatIconModule,
    MatTooltipModule,
    TranslateModule,
  ],
  templateUrl: './task-project-create-edit.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./task-project-create-edit.component.scss'],
})
export class TaskProjectCreateEditComponent implements OnInit {
  public form: FormGroup;
  public incomingProject: ITaskProject;
  public deleteDisabled: boolean;
  private authData: AuthData = this.authService.authDataSignal();
  private readonly destroyRef = inject(DestroyRef);
  /** Whether the Project key can still be set here: always on create, once (Company admin, generated key) on edit. */
  public readonly keyEditable = signal(true);
  /** Whether the edited key is a generated one that can be corrected once. */
  public readonly keyChangeable = signal(false);
  /** Set once the user types a key, so the name stops overwriting it with a suggestion. */
  private keyTypedByHand = false;

  constructor(
    public dialog: MatDialog,
    public matDialogRef: MatDialogRef<TaskProjectCreateEditComponent>,
    @Inject(MAT_DIALOG_DATA) public data: any,
    private formBuilder: FormBuilder,
    private authService: AuthenticationService,
  ) {}

  ngOnInit() {
    this.createForm();
    if (this.data && this.data.project) {
      this.incomingProject = this.data.project;
      this.form.patchValue(this.data.project);
      // A Project key is fixed once set; only a generated one can be
      // corrected, once, by a Company admin (the backend enforces the same).
      const isCompanyAdmin =
        this.authData.role === Role.Admin ||
        this.authData.role === Role.Superadmin;
      this.keyChangeable.set(Boolean(this.incomingProject.keyChangeable));
      this.keyEditable.set(this.keyChangeable() && isCompanyAdmin);
      if (!this.keyEditable()) {
        this.form.get('key').disable();
      }
    } else {
      this.deleteDisabled = true;
      this.form
        .get('name')
        .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((name: string) => {
          if (!this.keyTypedByHand) {
            this.form.get('key').setValue(suggestProjectKey(name));
          }
        });
    }
  }

  onKeyInput() {
    this.keyTypedByHand = true;
  }

  closeDialog(action: string, result: any) {
    this.matDialogRef.close({ result, action });
  }

  onSubmit() {
    if (this.form.valid) {
      this.form
        .get('slackChannel')
        .patchValue(
          this.form.value.slackChannel
            ? this.form.value.slackChannel.trim()
            : this.form.value.slackChannel,
        );
      // isPrivate is stored as an int (0/1) column, but the checkbox's
      // change event emits a real boolean once the user has toggled it.
      const value = { ...this.form.value, isPrivate: this.form.value.isPrivate ? 1 : 0 };
      // A disabled (fixed) key is left out, so the stored key is never touched.
      if (this.form.get('key').enabled) {
        value.key = normalizeProjectKey(this.form.get('key').value);
      }
      if (this.incomingProject) {
        this.closeDialog('edit', value);
      } else {
        this.closeDialog('save', value);
      }
    }
  }

  onDelete() {
    if (this.incomingProject) {
      this.closeDialog('delete', this.incomingProject);
    }
  }

  createForm() {
    this.form = this.formBuilder.group({
      id: null,
      userId: this.authData.id,
      name: ['', Validators.required],
      key: [
        '',
        [Validators.required, Validators.pattern(/^[A-Za-z]{2,6}$/)],
      ],
      isPrivate: [0],
      logo: 'not_interested',
      members: '',
      slackChannel: '',
      description: '',
      companyId: this.authData.companyId,
      taskProjectPermissions: [
        [{ userId: this.authData.id, permission: 'admin' }],
      ],
      createdAt: new Date(),
      phases: [
        [
          {
            name: 'All ideas',
          },
          {
            name: 'ToDo',
          },
          {
            name: 'Done',
          },
        ],
      ],
    });
  }
}
