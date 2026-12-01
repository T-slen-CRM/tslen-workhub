import { Component, inject, input, linkedSignal, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { ToastrService } from 'ngx-toastr';
import { ConfigurationService } from '../../../services/ConfigurationService';

/**
 * The Company's Agent access switch (ADR 0004). While it is off, every API
 * token of the Company is refused. Only a Company admin can change it; the
 * backend enforces that, this page lives under /admin.
 */
@Component({
    selector: 'app-agent-access-card',
    standalone: true,
    imports: [MatSlideToggleModule, TranslateModule],
    templateUrl: './agent-access-card.component.html',
    styleUrls: ['./agent-access-card.component.scss'],
})
export class AgentAccessCardComponent {
    private readonly http = inject(HttpClient);
    private readonly config = inject(ConfigurationService);
    private readonly toastr = inject(ToastrService);
    private readonly translate = inject(TranslateService);

    readonly companyId = input.required<number>();
    readonly enabled = input(false);

    /** Follows the bound value, and the user's toggles in between. */
    readonly on = linkedSignal(() => this.enabled());
    readonly saving = signal(false);

    toggle (enabled: boolean): void {
        const previous = this.on();
        this.on.set(enabled);
        this.saving.set(true);
        const url = `${this.config.getApiHost()}/company/${this.companyId()}/agent-access`;
        this.http.patch<{ agentAccess: boolean }>(url, { enabled }).subscribe({
            next: (res) => {
                this.on.set(res?.agentAccess ?? enabled);
                this.saving.set(false);
                this.toastr.success(this.translate.instant('company_rules.agent_access_saved'));
            },
            error: () => {
                this.on.set(previous);
                this.saving.set(false);
                this.toastr.error(this.translate.instant('company_rules.agent_access_error'));
            },
        });
    }
}
