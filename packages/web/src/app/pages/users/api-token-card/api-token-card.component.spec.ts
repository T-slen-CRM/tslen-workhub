import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { Clipboard } from '@angular/cdk/clipboard';
import { ToastrService } from 'ngx-toastr';
import { ApiTokenScope } from '@tslen-workhub/shared';
import { ApiTokenCardComponent } from './api-token-card.component';
import { ApiTokenService, ApiTokenSummary, CreateApiTokenRequest } from '../../../services/api-token.service';

describe('ApiTokenCardComponent', () => {
    let fixture: ComponentFixture<ApiTokenCardComponent>;
    let component: ApiTokenCardComponent;
    let tokens: ReturnType<typeof signal<ApiTokenSummary[]>>;
    let createdPlaintext: ReturnType<typeof signal<string | null>>;
    let serviceStub: {
        tokens: typeof tokens;
        loading: ReturnType<typeof signal<boolean>>;
        createdPlaintext: typeof createdPlaintext;
        load: jasmine.Spy;
        create: jasmine.Spy;
        revoke: jasmine.Spy;
        clearPlaintext: jasmine.Spy;
    };
    let clipboard: jasmine.SpyObj<Clipboard>;
    let toastr: jasmine.SpyObj<ToastrService>;

    const summary = (overrides: Partial<ApiTokenSummary> = {}): ApiTokenSummary => ({
        id: 1,
        name: 'Claude Code',
        scope: ApiTokenScope.ReadOnly,
        createdAt: '2026-01-01',
        lastUsedAt: null,
        expiresAt: null,
        revokedAt: null,
        ...overrides,
    });

    beforeEach(async () => {
        tokens = signal<ApiTokenSummary[]>([]);
        createdPlaintext = signal<string | null>(null);
        serviceStub = {
            tokens,
            loading: signal(false),
            createdPlaintext,
            load: jasmine.createSpy('load').and.returnValue(of([])),
            create: jasmine.createSpy('create').and.callFake((request: CreateApiTokenRequest) => {
                createdPlaintext.set('fresh-secret');
                tokens.set([summary({ name: request.name, scope: request.scope })]);
                return of({ id: 1, name: request.name, token: 'fresh-secret', scope: request.scope, createdAt: '2026-01-01', expiresAt: null });
            }),
            revoke: jasmine.createSpy('revoke').and.returnValue(of(undefined)),
            clearPlaintext: jasmine.createSpy('clearPlaintext').and.callFake(() => createdPlaintext.set(null)),
        };
        clipboard = jasmine.createSpyObj('Clipboard', ['copy']);
        toastr = jasmine.createSpyObj('ToastrService', ['success', 'error']);

        await TestBed.configureTestingModule({
            imports: [ApiTokenCardComponent, NoopAnimationsModule],
            providers: [
                { provide: ApiTokenService, useValue: serviceStub },
                { provide: Clipboard, useValue: clipboard },
                { provide: ToastrService, useValue: toastr },
            ],
        }).compileComponents();

        fixture = TestBed.createComponent(ApiTokenCardComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    function text (): string {
        return (fixture.nativeElement as HTMLElement).textContent ?? '';
    }

    it('loads tokens on init and shows the token form', () => {
        expect(serviceStub.load).toHaveBeenCalled();
        expect(fixture.nativeElement.querySelector('.generate-btn')).toBeTruthy();
        expect(fixture.nativeElement.querySelector('.token-name-input')).toBeTruthy();
    });

    it('defaults the form to a read-only token that expires in 90 days', () => {
        expect(component.scope()).toBe(ApiTokenScope.ReadOnly);
        expect(component.expiresInDays()).toBe(90);
    });

    it('does not generate a token without a name', () => {
        component.name.set('   ');
        component.generate();
        expect(serviceStub.create).not.toHaveBeenCalled();
    });

    it('generate() sends the chosen name, scope and expiry, then resets the name', () => {
        component.name.set(' Cursor ');
        component.scope.set(ApiTokenScope.ReadWrite);
        component.expiresInDays.set(null);

        component.generate();

        expect(serviceStub.create).toHaveBeenCalledWith({ name: 'Cursor', scope: ApiTokenScope.ReadWrite, expiresInDays: null });
        expect(component.name()).toBe('');
    });

    it('shows the one-time plaintext after creation', () => {
        component.name.set('Cursor');
        component.generate();
        fixture.detectChanges();
        const secretField: HTMLInputElement | null = fixture.nativeElement.querySelector('.token-value');
        expect(secretField).toBeTruthy();
        expect(secretField!.value).toBe('fresh-secret');
    });

    it('copy() copies the plaintext to the clipboard and notifies', () => {
        component.name.set('Cursor');
        component.generate();
        component.copy();
        expect(clipboard.copy).toHaveBeenCalledWith('fresh-secret');
        expect(toastr.success).toHaveBeenCalled();
    });

    it('copy() is a no-op when there is no plaintext to copy', () => {
        component.copy();
        expect(clipboard.copy).not.toHaveBeenCalled();
    });

    it('lists each token with its scope, expiry and last use', () => {
        tokens.set([
            summary({ id: 1, name: 'Claude Code', scope: ApiTokenScope.ReadOnly, expiresAt: '2099-01-01', lastUsedAt: '2026-05-05' }),
            summary({ id: 2, name: 'Zapier', scope: ApiTokenScope.ReadWrite }),
        ]);
        fixture.detectChanges();

        const rows = fixture.nativeElement.querySelectorAll('.token-existing');
        expect(rows.length).toBe(2);
        expect(rows[0].textContent).toContain('Read-only');
        expect(rows[0].textContent).toContain('expires');
        expect(rows[0].textContent).toContain('last used');
        expect(rows[1].textContent).toContain('Read-write');
        expect(rows[1].textContent).toContain('never expires');
        expect(rows[1].textContent).toContain('never used');
    });

    it('shows a revoked token as revoked, without a revoke button', () => {
        tokens.set([summary({ revokedAt: '2026-06-01' })]);
        fixture.detectChanges();

        const row: HTMLElement = fixture.nativeElement.querySelector('.token-existing');
        expect(row.textContent).toContain('Revoked');
        expect(row.querySelector('.revoke-btn')).toBeNull();
    });

    it('shows an expired token as expired', () => {
        tokens.set([summary({ expiresAt: '2020-01-01' })]);
        fixture.detectChanges();

        expect(text()).toContain('Expired');
    });

    it('revoke() revokes by id', () => {
        component.revoke(42);
        expect(serviceStub.revoke).toHaveBeenCalledWith(42);
    });
});
