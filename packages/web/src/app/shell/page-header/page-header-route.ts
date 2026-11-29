import { ActivatedRouteSnapshot } from '@angular/router';

/**
 * Route data flag for pages that render their own <app-page-header>.
 * The shell skips the legacy app-breadcrumb for them, so the title isn't
 * shown twice while pages are migrated one by one (#24-#26).
 *
 *   { path: 'pending', component: PendingComponent, data: { pageHeader: true } }
 */
export const PAGE_HEADER_ROUTE_DATA = { pageHeader: true } as const;

export function routeHasPageHeader(root: ActivatedRouteSnapshot): boolean {
  let route = root;
  while (route.firstChild) {
    route = route.firstChild;
  }
  return route.data?.['pageHeader'] === true;
}
