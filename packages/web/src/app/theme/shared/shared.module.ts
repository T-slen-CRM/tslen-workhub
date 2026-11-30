import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';

import { DataFilterPipe } from './components/data-table/data-filter.pipe';

import { NgClickOutsideModule} from 'ng-click-outside2';
import { SpinnerComponent } from './components/spinner/spinner.component';
import {MatStepperModule} from "@angular/material/stepper";
import {NotificationModalModule} from "./components/notification-modal/notification-modal.module";
import {
  PERFECT_SCROLLBAR_CONFIG,
  PerfectScrollbarConfigInterface,
  PerfectScrollbarModule
} from "ngx-perfect-scrollbar-next";

const DEFAULT_PERFECT_SCROLLBAR_CONFIG: PerfectScrollbarConfigInterface = {
  suppressScrollX: true
};

@NgModule({
  imports: [
    CommonModule,
    PerfectScrollbarModule,
    FormsModule,
    ReactiveFormsModule,
    NotificationModalModule
  ],
  exports: [
    MatStepperModule,
    CommonModule,
    PerfectScrollbarModule,
    FormsModule,
    ReactiveFormsModule,
    DataFilterPipe,
    NgClickOutsideModule,
    SpinnerComponent,
  ],
  declarations: [
    DataFilterPipe,
    SpinnerComponent,
  ],
  providers: [
    {
      provide: PERFECT_SCROLLBAR_CONFIG,
      useValue: DEFAULT_PERFECT_SCROLLBAR_CONFIG
    }
  ]
})
export class SharedModule { }
