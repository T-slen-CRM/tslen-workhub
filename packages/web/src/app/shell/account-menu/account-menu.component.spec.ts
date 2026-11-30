import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Router, provideRouter } from '@angular/router';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { TranslateModule } from '@ngx-translate/core';
import { AccountMenuComponent } from './account-menu.component';
import { AuthenticationService } from '../../services/auth.service';
import { DataService } from '../../services/data.service';
import { UserService } from '../../services/user.service';
import { LanguageService } from '../../language/language.service';
import { ThemePreferenceService } from '../../services/theme-preference.service';

describe('AccountMenuComponent', () => {
  let auth: jasmine.SpyObj<AuthenticationService>;
  let data: jasmine.SpyObj<DataService>;
  let language: jasmine.SpyObj<LanguageService>;
  let theme: { preference: ReturnType<typeof signal<string>>; setPreference: jest.Mock };
  let users: { userFirstName: BehaviorSubject<string>; userLastName: BehaviorSubject<string> };

  function create() {
    TestBed.configureTestingModule({
      imports: [AccountMenuComponent, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: AuthenticationService, useValue: auth },
        { provide: DataService, useValue: data },
        { provide: LanguageService, useValue: language },
        { provide: ThemePreferenceService, useValue: theme },
        { provide: UserService, useValue: users },
      ],
    });
    const fixture = TestBed.createComponent(AccountMenuComponent);
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    auth = jasmine.createSpyObj('AuthenticationService', ['logout', 'authDataSignal']);
    auth.authDataSignal.and.returnValue({ id: 7, firstName: 'Maria', lastName: 'Kovalenko', email: 'm@example.test', avatar: '' } as never);
    data = jasmine.createSpyObj('DataService', ['getOneUser']);
    data.getOneUser.and.returnValue(of({ body: { language: 'uk' } }) as never);
    language = jasmine.createSpyObj('LanguageService', ['changeLang']);
    theme = { preference: signal('light'), setPreference: jest.fn() };
    users = { userFirstName: new BehaviorSubject<string>(null as never), userLastName: new BehaviorSubject<string>(null as never) };
  });

  it("shows the Caller's initials on the trigger and names it for screen readers", () => {
    const el: HTMLElement = create().nativeElement;
    const trigger = el.querySelector('button.account-menu__trigger');
    expect(trigger?.textContent?.trim()).toBe('MK');
    expect(trigger?.getAttribute('aria-label')).toBeTruthy();
  });

  it("applies the Caller's saved language on start, falling back to English", () => {
    create();
    expect(language.changeLang).toHaveBeenCalledWith('uk');

    TestBed.resetTestingModule();
    language.changeLang.calls.reset();
    data.getOneUser.and.returnValue(throwError(() => new Error('offline')) as never);
    create();
    expect(language.changeLang).toHaveBeenCalledWith('en');
  });

  it('follows name changes made on the profile page', () => {
    const fixture = create();
    users.userFirstName.next('Mariia');
    fixture.detectChanges();
    expect(fixture.componentInstance.displayName()).toBe('Mariia Kovalenko');
  });

  it('sets the theme preference', () => {
    create().componentInstance.setTheme('dark');
    expect(theme.setPreference).toHaveBeenCalledWith('dark');
  });

  it('switches language', () => {
    const fixture = create();
    language.changeLang.calls.reset();
    fixture.componentInstance.setLanguage('fr');
    expect(language.changeLang).toHaveBeenCalledWith('fr');
    expect(fixture.componentInstance.language()).toBe('fr');
  });

  it('logs out and returns to the sign-in page', () => {
    const fixture = create();
    const router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.returnValue(Promise.resolve(true));

    fixture.componentInstance.logout();

    expect(auth.logout).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/auth/login']);
  });
});
