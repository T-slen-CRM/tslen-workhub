import {Injectable, Signal, signal, WritableSignal} from '@angular/core';
import { HttpClient, HttpResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import {BehaviorSubject, Observable} from "rxjs";
import {map} from "rxjs/operators";
import {ConfigurationService} from "./ConfigurationService";
import {CurrentUser} from "@tslen-workhub/shared";

class AuthDataParams implements Partial<CurrentUser> {

    companyId: number;
    company: string;
    firstName: string;
    lastName: string;
    id: number;
    role: CurrentUser['role'];
    avatar: string;
    email: string;
    googlePermissions: CurrentUser['googlePermissions'];
    language: string;

    constructor(authData: Partial<CurrentUser>) {
        if (Object.keys(authData).length) {
            ({  firstName: this.firstName,
                lastName: this.lastName,
                companyId: this.companyId,
                company: this.company,
                id: this.id,
                role: this.role,
                avatar: this.avatar,
                email: this.email,
                googlePermissions: this.googlePermissions,
                language: this.language
            } = authData);
        }
    }
}

export class AuthData extends AuthDataParams  {

    constructor(authData: Partial<CurrentUser>) {
        super(authData);
    }

}

@Injectable({
    providedIn: 'root'
})
export class AuthenticationService {

    static UNKNOWN_USER: AuthData;
    private authData$: BehaviorSubject<AuthData>;
    public isGoogleLogged$: BehaviorSubject<boolean>;
    private apiHost: string;
    public get authData(): AuthData {
        return this.authData$.getValue();
    }

    private _authDataSignal: WritableSignal<AuthData> = signal({} as AuthData);
    public readonly authDataSignal: Signal<AuthData> = this._authDataSignal.asReadonly();

    constructor(private http: HttpClient, private configService: ConfigurationService) {
        AuthenticationService.UNKNOWN_USER = new AuthData({});
        this.authData$ = new BehaviorSubject<AuthData>(AuthenticationService.UNKNOWN_USER);
        this.isGoogleLogged$ = new BehaviorSubject<boolean>(false);
        this.apiHost = this.configService.getApiHost();
    }
    setGoogleLogged(isLoggedIn: boolean) {
        this.isGoogleLogged$.next(isLoggedIn);
    }

    logout() {
        localStorage.setItem('isLoggedIn', 'false');
        //remove jwt token from local storage
        localStorage.removeItem('jwtToken');
        this.authData$.next(new AuthData({}));
        // Without this, authDataSignal() keeps reporting the just-logged-out
        // user as still logged in for the rest of this SPA session - any
        // code gated on it (e.g. PreJoinLobbyComponent.isLoggedIn(), reached
        // via a client-side nav straight to a guest meeting link with no
        // full page reload to reset this singleton) fires an authenticated
        // request with no token, 401s, and gets bounced to /auth/login by
        // ErrorInterceptor.
        this._authDataSignal.set(new AuthData({}));
    }

    login(data: Record<string, unknown>): Observable<HttpResponse<unknown>> {
        return this.http.post(this.apiHost + '/auth/login', data, {
            observe: 'response'

        });
    }

    getCurrentUser(): Record<string, unknown> {
        // TODO: Enable after implementation
        if ( Object.keys(localStorage).length > 0 && localStorage.isLoggedIn === 'true' && localStorage.token) {
            return {
                isLoggedIn: localStorage.isLoggedIn,
                token: localStorage.token,
                email: localStorage.token,
                alias: localStorage.token.split('@')[0],
                expiration: new Date(Date.now() + 24 * 60 * 60 * 1000),
                fullName: localStorage.token.split('@')[0],
                userId: localStorage.userId,
            };
        }
        return {};
    }
    forgotPassword(data: object) {
        return this.http.post(this.apiHost + '/auth/forgot-password', data, {
            observe: 'response'
        });
    }

    getAuthData(router: Router | null = null): Observable<boolean> {
        return this.http.get(this.apiHost + '/auth/session-data').pipe(map((authData: AuthData) => {
            if (authData && Object.keys(authData).length) {
                this.authData$.next(new AuthData(authData));
                this._authDataSignal.set(authData);
                return true;
            }
            if (router){
                router.navigate(['auth/login']);
            }
            return false;
        }));
    }
    public updateAuthDataSignal(authData: Partial<CurrentUser>) {
        const nextAuthData = new AuthData(authData);
        this.authData$.next(nextAuthData);
        this._authDataSignal.set(nextAuthData);
    }
}
