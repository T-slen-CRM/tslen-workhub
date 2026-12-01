import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { ApiTokenScope } from '@tslen-workhub/shared';
import { ApiTokenService, ApiTokenSummary } from './api-token.service';
import { ConfigurationService } from './ConfigurationService';

describe('ApiTokenService', () => {
    let service: ApiTokenService;
    let httpMock: HttpTestingController;
    const base = 'http://api.test/api/v1/api-tokens';

    const summary = (overrides: Partial<ApiTokenSummary> = {}): ApiTokenSummary => ({
        id: 7,
        name: 'Claude Code',
        scope: ApiTokenScope.ReadOnly,
        createdAt: '2026-01-01',
        lastUsedAt: null,
        expiresAt: null,
        revokedAt: null,
        ...overrides,
    });

    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [HttpClientTestingModule],
            providers: [
                ApiTokenService,
                {
                    provide: ConfigurationService,
                    useValue: { getApiHost: () => 'http://api.test/api/v1' },
                },
            ],
        });
        service = TestBed.inject(ApiTokenService);
        httpMock = TestBed.inject(HttpTestingController);
    });

    afterEach(() => httpMock.verify());

    it('load() populates tokens', () => {
        service.load().subscribe();
        const req = httpMock.expectOne(base);
        expect(req.request.method).toBe('GET');
        req.flush([summary()]);

        expect(service.tokens().length).toBe(1);
        expect(service.loading()).toBe(false);
    });

    it('create() sends name, scope and expiry, exposes the one-time plaintext and lists the new token first', () => {
        service.tokens.set([summary({ id: 1, name: 'Old' })]);

        service.create({ name: 'Claude Code', scope: ApiTokenScope.ReadOnly, expiresInDays: 30 }).subscribe();
        const req = httpMock.expectOne(base);
        expect(req.request.method).toBe('POST');
        expect(req.request.body).toEqual({ name: 'Claude Code', scope: ApiTokenScope.ReadOnly, expiresInDays: 30 });
        req.flush({ id: 9, name: 'Claude Code', token: 'plence-secret-123', scope: ApiTokenScope.ReadOnly, createdAt: '2026-02-02', expiresAt: '2026-03-04' });

        expect(service.createdPlaintext()).toBe('plence-secret-123');
        expect(service.tokens().map((t) => t.id)).toEqual([9, 1]);
        expect(service.tokens()[0]).toEqual(summary({ id: 9, createdAt: '2026-02-02', expiresAt: '2026-03-04' }));
    });

    it('revoke() keeps the token listed, marked revoked, and clears any shown plaintext', () => {
        service.tokens.set([summary({ id: 9 })]);
        service.createdPlaintext.set('secret');

        service.revoke(9).subscribe();
        const req = httpMock.expectOne(`${base}/9`);
        expect(req.request.method).toBe('DELETE');
        req.flush(null);

        expect(service.tokens().length).toBe(1);
        expect(service.tokens()[0].revokedAt).not.toBeNull();
        expect(service.createdPlaintext()).toBeNull();
    });
});
