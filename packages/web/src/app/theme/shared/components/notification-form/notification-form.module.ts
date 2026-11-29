import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NotificationFormComponent } from './notification-form/notification-form.component';
import { HelpersModule } from "../../../../helpers/helpers.module";
import {MatButtonModule} from "@angular/material/button";
import {MatFormFieldModule} from "@angular/material/form-field";
import {FormsModule, ReactiveFormsModule} from "@angular/forms";
import {MatInputModule} from "@angular/material/input";
import { TranslateModule } from '@ngx-translate/core';



@NgModule({
    declarations: [
        NotificationFormComponent
    ],
    exports: [
        NotificationFormComponent
    ],
    imports: [
        CommonModule,
        HelpersModule,
        MatButtonModule,
        MatFormFieldModule,
        FormsModule,
        ReactiveFormsModule,
        MatInputModule,
        TranslateModule,
    ]
})
export class NotificationFormModule { }
