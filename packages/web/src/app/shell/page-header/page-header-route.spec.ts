import { ActivatedRouteSnapshot } from '@angular/router';
import { routeHasPageHeader } from './page-header-route';

function snapshot(data: Record<string, unknown>, child?: ActivatedRouteSnapshot): ActivatedRouteSnapshot {
  return { data, firstChild: child ?? null } as unknown as ActivatedRouteSnapshot;
}

describe('routeHasPageHeader', () => {
  it('is false for a page that still relies on the legacy breadcrumb', () => {
    expect(routeHasPageHeader(snapshot({}, snapshot({}, snapshot({ animation: 'X' }))))).toBeFalse();
  });

  it('is true when the deepest active route declares its own page header', () => {
    expect(routeHasPageHeader(snapshot({}, snapshot({}, snapshot({ pageHeader: true }))))).toBeTrue();
  });

  it('only the deepest route counts, so a parent flag does not hide headers for unmigrated children', () => {
    expect(routeHasPageHeader(snapshot({ pageHeader: true }, snapshot({})))).toBeFalse();
  });
});
