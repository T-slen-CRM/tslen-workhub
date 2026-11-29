import { BrowserModule } from '@angular/platform-browser';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { APP_INITIALIZER, NgModule } from '@angular/core';

import { AppRoutingModule } from './app-routing.module';
import { SharedModule } from './theme/shared/shared.module';
import { AppComponent } from './app.component';
import { provideMaterialSymbols } from './theme/material-symbols';
import { AdminComponent } from './theme/layout/admin/admin.component';
import { AuthComponent } from './theme/layout/auth/auth.component';


/* Menu Items */
import { NavigationItem } from './theme/layout/admin/navigation/navigation';

import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import {
  HTTP_INTERCEPTORS,
  provideHttpClient,
  withInterceptorsFromDi,
  withXhr,
} from '@angular/common/http';
import { HttpRequestInterceptor } from './services/http-request.interceptor';

import { AuthenticationModule } from './pages/authentication/authentication.module';
import { ToastrModule } from 'ngx-toastr';
import { MatBadgeModule } from '@angular/material/badge';
import { WINDOW_PROVIDERS } from './injection/window';
import { ErrorInterceptor } from './services/error.interceptor';
import { MatMenuModule } from '@angular/material/menu';
import { LoaderInterceptor } from './interceptors/loader.interceptor';
import { AuthInterceptor } from './interceptors/auth.interceptor';
import { VersionCheckInterceptor } from './interceptors/version-check.interceptor';
import { TimerComponent } from './feature/timer-pomodoro/timer/timer.component';
import { LanguageConfigurationModule } from './language/languageConfiguration.module';
import { LanguageService } from './language/language.service';
import { LiveKitWebSocketService } from './pages/live-kit/live-kitWebSocket.service';
import { HelpersModule } from './helpers/helpers.module';
import { CallComponent } from './pages/call/wellcome/call.component';
import { MeetingRoomComponent } from './meeting-room/meeting-room.component';
import { NotificationBellComponent } from './tslen-components/notification-bell/notification-bell.component';
import { NewVersionBannerComponent } from './components/new-version-banner/new-version-banner.component';
import { MatSidenavModule } from '@angular/material/sidenav';
import { TopBarComponent } from './shell/top-bar/top-bar.component';
import { ShellNavComponent } from './shell/shell-nav/shell-nav.component';

function initLang(langService: LanguageService) {
  return () => langService.setDefaultLangFromBrowser();
}

@NgModule({
  declarations: [
    AppComponent,
    AdminComponent,
    AuthComponent,
  ],
  bootstrap: [AppComponent],
  imports: [
    AppRoutingModule,
    BrowserModule,
    BrowserAnimationsModule,
    SharedModule,
    MatBadgeModule,
    FormsModule,
    ReactiveFormsModule,
    AuthenticationModule,
    // NgbModule,
    CommonModule,
    ToastrModule.forRoot({ timeOut: 3000 }),
    MatMenuModule,
    TimerComponent,
    LanguageConfigurationModule,
    HelpersModule,
    CallComponent,
    MeetingRoomComponent,
    NotificationBellComponent,
    NewVersionBannerComponent,
    MatSidenavModule,
    TopBarComponent,
    ShellNavComponent,
  ],
  providers: [
    NavigationItem,
    WINDOW_PROVIDERS,
    {
      provide: APP_INITIALIZER,
      useFactory: () => () => {},
      deps: [LiveKitWebSocketService],
      multi: true,
    },
    {
      provide: APP_INITIALIZER,
      useFactory: initLang,
      deps: [LanguageService],
      multi: true,
    },
    {
      provide: HTTP_INTERCEPTORS,
      useClass: HttpRequestInterceptor,
      multi: true,
    },
    { provide: HTTP_INTERCEPTORS, useClass: ErrorInterceptor, multi: true },
    { provide: HTTP_INTERCEPTORS, useClass: LoaderInterceptor, multi: true },
    { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
    { provide: HTTP_INTERCEPTORS, useClass: VersionCheckInterceptor, multi: true },
    provideHttpClient(withXhr(), withInterceptorsFromDi()),
    provideMaterialSymbols(),
  ],
})
export class AppModule {}
