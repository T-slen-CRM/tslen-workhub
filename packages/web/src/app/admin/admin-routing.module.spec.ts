import { Routes } from '@angular/router';
import { ADMIN_ROUTES } from './admin-routing.module';

function flatten(routes: Routes): Routes {
  return routes.flatMap((r) => [r, ...flatten(r.children ?? [])]);
}

describe('Admin routes', () => {
  it('keeps the audit log restricted to Company admins', () => {
    const route = flatten(ADMIN_ROUTES).find((r) => r.path === 'audit-log');
    expect(route?.data?.['roles']).toEqual(['admin']);
  });
});
