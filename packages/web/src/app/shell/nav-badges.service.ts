import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Role } from '@tslen-workhub/shared';
import { PendingService } from '../services/pending.service';

/** Counts shown next to sidebar items, keyed by nav item id. */
@Injectable({ providedIn: 'root' })
export class NavBadgesService {
  private readonly pending = inject(PendingService);
  private readonly pendingCount = toSignal(this.pending.pendingCount, { initialValue: null });

  readonly badges = computed<Record<string, number | null>>(() => ({ pending: this.pendingCount() }));

  /** Seed the counts for what the Caller's role can see (the Pending page: Company admin, Manager). */
  load(role: Role | undefined): void {
    if (role !== Role.Admin && role !== Role.Manager) {
      return;
    }
    this.pending.getPendingData().subscribe((rows: unknown[]) => {
      this.pending.setCreativePendingCount(rows?.length ?? 0, true);
    });
  }
}
