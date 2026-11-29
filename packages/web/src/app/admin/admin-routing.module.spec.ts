import { Routes } from '@angular/router';
import { ADMIN_ROUTES } from './admin-routing.module';

function flatten(routes: Routes): Routes {
  return routes.flatMap((r) => [r, ...flatten(r.children ?? [])]);
}

describe('Admin routes', () => {
  // These pages render <app-page-header> themselves (#24), so the shell must
  // not also draw the legacy breadcrumb title above them.
  it.each(['pending', 'company-rules', 'inventory', 'inventory-create', 'inventory-update/:id', 'audit-log', 'manage-user-update/:id'])(
    '%s declares its own page header',
    (path) => {
      const route = flatten(ADMIN_ROUTES).find((r) => r.path === path);
      expect(route?.data?.['pageHeader']).toBe(true);
    },
  );

  it('keeps the audit log restricted to Company admins', () => {
    const route = flatten(ADMIN_ROUTES).find((r) => r.path === 'audit-log');
    expect(route?.data?.['roles']).toEqual(['admin']);
  });
});
