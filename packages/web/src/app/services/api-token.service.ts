import { inject, Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, finalize, tap } from 'rxjs';
import { ApiTokenExpiryDays, ApiTokenScope } from '@tslen-workhub/shared';
import { ConfigurationService } from './ConfigurationService';

export interface ApiTokenSummary {
    id: number;
    name: string;
    scope: ApiTokenScope;
    createdAt: string;
    lastUsedAt: string | null;
    expiresAt: string | null;
    revokedAt: string | null;
}

export interface ApiTokenCreated {
    id: number;
    name: string;
    token: string;
    scope: ApiTokenScope;
    createdAt: string;
    expiresAt: string | null;
}

export interface CreateApiTokenRequest {
    name: string;
    scope: ApiTokenScope;
    /** null: the token never expires. */
    expiresInDays: ApiTokenExpiryDays | null;
}

/**
 * Manages the logged-in user's API tokens, one per AI tool. The backend
 * only ever returns a token's plaintext value once, at creation time (it
 * stores a hash), so `createdPlaintext` holds that value transiently for
 * the UI to show-and-copy, and is cleared as soon as the user is done
 * with it. Revoked tokens stay in the list (the backend keeps them so
 * history can still name them).
 */
@Injectable({ providedIn: 'root' })
export class ApiTokenService {
    private readonly http = inject(HttpClient);
    private readonly config = inject(ConfigurationService);

    readonly tokens = signal<ApiTokenSummary[]>([]);
    readonly loading = signal(false);
    readonly createdPlaintext = signal<string | null>(null);

    private baseUrl (): string {
        return this.config.getApiHost() + '/api-tokens';
    }

    load (): Observable<ApiTokenSummary[]> {
        this.loading.set(true);
        return this.http.get<ApiTokenSummary[]>(this.baseUrl()).pipe(
            tap((tokens) => this.tokens.set(tokens ?? [])),
            finalize(() => this.loading.set(false)),
        );
    }

    create (request: CreateApiTokenRequest): Observable<ApiTokenCreated> {
        this.loading.set(true);
        return this.http.post<ApiTokenCreated>(this.baseUrl(), request).pipe(
            tap((created) => {
                this.createdPlaintext.set(created.token);
                const summary: ApiTokenSummary = {
                    id: created.id,
                    name: created.name,
                    scope: created.scope,
                    createdAt: created.createdAt,
                    lastUsedAt: null,
                    expiresAt: created.expiresAt,
                    revokedAt: null,
                };
                // Newest first, matching the backend's order.
                this.tokens.update((list) => [summary, ...list]);
            }),
            finalize(() => this.loading.set(false)),
        );
    }

    revoke (id: number): Observable<void> {
        this.loading.set(true);
        return this.http.delete<void>(`${this.baseUrl()}/${id}`).pipe(
            tap(() => {
                const revokedAt = new Date().toISOString();
                this.tokens.update((list) => list.map((token) => (
                    token.id === id && !token.revokedAt ? { ...token, revokedAt } : token
                )));
                this.createdPlaintext.set(null);
            }),
            finalize(() => this.loading.set(false)),
        );
    }

    /** Dismiss the one-time plaintext once the user has copied/stored it. */
    clearPlaintext (): void {
        this.createdPlaintext.set(null);
    }
}
