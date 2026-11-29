import { PageHeaderComponent } from '../../shell/page-header/page-header.component';
import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MainWallComponent } from './main-wall/main-wall.component';
import {MainWallRoutingModule} from "./main-wall-routing.module";
import {TslenComponentsModule} from "../../tslen-components/tslen-components.module";
import {BirthdayListComponent} from "../../tslen-components/birthday-list/birthday-list.component";
import {AbsentUserComponent} from "../../tslen-components/absent-user/absent-user.component";
import {TodayMeetingsComponent} from "../../tslen-components/today-meetings/today-meetings.component";
import {MatButtonModule} from "@angular/material/button";
import { TranslateModule } from '@ngx-translate/core';
import { LiveKitRoutingModule } from '../live-kit/live-kit-routing.module';

@NgModule({
  declarations: [
    MainWallComponent
  ],
    imports: [
    PageHeaderComponent,
        TranslateModule,
        CommonModule,
        MainWallRoutingModule,
        TslenComponentsModule,
        BirthdayListComponent,
        AbsentUserComponent,
        TodayMeetingsComponent,
        MatButtonModule,
        LiveKitRoutingModule
    ]
})
export class MainWallModule { }
