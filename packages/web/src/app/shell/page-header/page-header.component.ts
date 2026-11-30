import { ChangeDetectionStrategy, Component, effect, inject, input } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';

export interface PageHeaderCrumb {
  label: string;
  /** Router link; a crumb without one is shown as plain text. */
  link?: string | readonly unknown[];
}

/**
 * The header every page opens with (ADR 0003): breadcrumbs, title,
 * optional description, actions on the right, optional tabs underneath.
 *
 *   <app-page-header heading="Inventory" [breadcrumbs]="crumbs">
 *     <button pageActions mat-flat-button>Add item</button>
 *     <nav pageTabs mat-tab-nav-bar>…</nav>
 *   </app-page-header>
 */
@Component({
  selector: 'app-page-header',
  standalone: true,
  imports: [RouterLink, MatIconModule],
  templateUrl: './page-header.component.html',
  styleUrl: './page-header.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PageHeaderComponent {
  readonly heading = input.required<string>();
  readonly description = input<string>();
  readonly breadcrumbs = input<readonly PageHeaderCrumb[]>([]);

  constructor() {
    // The page heading is also the browser tab title (same format the old
    // breadcrumb component used).
    const title = inject(Title);
    effect(() => {
      const heading = this.heading();
      if (heading) {
        title.setTitle(`${heading} | CRM`);
      }
    });
  }
}
