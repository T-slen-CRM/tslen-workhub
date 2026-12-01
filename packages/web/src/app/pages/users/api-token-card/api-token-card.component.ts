import { Component, inject, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Clipboard } from '@angular/cdk/clipboard';
import { ToastrService } from 'ngx-toastr';
import { ApiTokenExpiryDays, ApiTokenScope } from '@tslen-workhub/shared';
import { LoadingButtonComponent } from '../../../helpers/loading-button/loading-button.component';
import { ApiTokenService, ApiTokenSummary } from '../../../services/api-token.service';

/**
 * Self-contained card for the logged-in user's API tokens, one per AI tool.
 * - A form creates a token with a name, a scope and an expiry.
 * - Just generated: shows the plaintext value once, with a copy button.
 * - The list shows every token, including expired and revoked ones, with
 *   its scope, expiry and last use. Revoking keeps the token listed.
 */
@Component({
    selector: 'app-api-token-card',
    standalone: true,
    imports: [
        CommonModule,
        MatButtonModule,
        MatFormFieldModule,
        MatIconModule,
        MatInputModule,
        MatSelectModule,
        LoadingButtonComponent,
    ],
    templateUrl: './api-token-card.component.html',
    styleUrls: ['./api-token-card.component.scss'],
})
export class ApiTokenCardComponent implements OnInit {
    protected readonly service = inject(ApiTokenService);
    private readonly clipboard = inject(Clipboard);
    private readonly toastr = inject(ToastrService);

    protected readonly scopeOptions = [
        { value: ApiTokenScope.ReadOnly, label: 'Read-only' },
        { value: ApiTokenScope.ReadWrite, label: 'Read-write' },
    ];

    protected readonly expiryOptions: { value: ApiTokenExpiryDays | null; label: string }[] = [
        { value: 30, label: '30 days' },
        { value: 90, label: '90 days' },
        { value: 365, label: '1 year' },
        { value: null, label: 'Never' },
    ];

    // Safest defaults for a token handed to an AI tool.
    readonly name = signal('');
    readonly scope = signal<ApiTokenScope>(ApiTokenScope.ReadOnly);
    readonly expiresInDays = signal<ApiTokenExpiryDays | null>(90);

    ngOnInit (): void {
        this.service.load().subscribe({
            error: () => this.toastr.error('Could not load API tokens'),
        });
    }

    generate (): void {
        const name = this.name().trim();
        if (!name) {
            return;
        }
        this.service.create({ name, scope: this.scope(), expiresInDays: this.expiresInDays() }).subscribe({
            next: () => this.name.set(''),
            error: () => this.toastr.error('Could not create API token'),
        });
    }

    copy (): void {
        const token = this.service.createdPlaintext();
        if (!token) {
            return;
        }
        this.clipboard.copy(token);
        this.toastr.success('API token copied to clipboard');
    }

    done (): void {
        this.service.clearPlaintext();
    }

    revoke (id: number): void {
        this.service.revoke(id).subscribe({
            error: () => this.toastr.error('Could not revoke API token'),
        });
    }

    protected scopeLabel (scope: ApiTokenScope): string {
        return scope === ApiTokenScope.ReadOnly ? 'Read-only' : 'Read-write';
    }

    protected isExpired (token: ApiTokenSummary): boolean {
        return !!token.expiresAt && new Date(token.expiresAt).getTime() <= Date.now();
    }
}
