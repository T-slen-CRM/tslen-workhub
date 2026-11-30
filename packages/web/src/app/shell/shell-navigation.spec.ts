import { Role } from '@tslen-workhub/shared';
import { companyLabel, visibleNavGroups } from './shell-navigation';

describe('visibleNavGroups', () => {
  const ids = (role: Role | undefined) =>
    visibleNavGroups(role).map((g) => [g.id, g.items.map((i) => i.id)]);

  it('a user sees only the Work group', () => {
    expect(ids(Role.User)).toEqual([
      ['work', ['main-wall', 'personal-schedule', 'common-schedule', 'tasks-manager', 'manage-users', 'tslen-meet', 'google-meet', 'ip-checker']],
    ]);
  });

  it('a manager also sees the Admin group, without the audit log', () => {
    expect(ids(Role.Manager)).toEqual([
      ['work', jasmine.any(Array)],
      ['admin', ['pending', 'company-rules', 'inventory']],
    ]);
  });

  it('a Company admin sees the audit log too', () => {
    expect(ids(Role.Admin)[1]).toEqual(['admin', ['pending', 'company-rules', 'inventory', 'audit-log']]);
  });

  it('a Superadmin, who belongs to no Company, sees no Company admin pages', () => {
    expect(ids(Role.Superadmin).map(([id]) => id)).toEqual(['work']);
  });

  it('shows only the Work group while the role is still unknown', () => {
    expect(ids(undefined).map(([id]) => id)).toEqual(['work']);
  });

  it('marks the IP checker as an external link that opens in a new tab', () => {
    const ip = visibleNavGroups(Role.User)[0].items.find((i) => i.id === 'ip-checker');
    expect(ip?.external).toBeTrue();
  });
});

describe('companyLabel', () => {
  it("shows the Caller's Company", () => {
    expect(companyLabel({ role: Role.User, company: 'Acme Logistics' })).toEqual({ kind: 'company', name: 'Acme Logistics' });
  });

  it('shows a platform label for a Superadmin, who has no Company', () => {
    expect(companyLabel({ role: Role.Superadmin, company: '' })).toEqual({ kind: 'platform' });
  });

  it('shows nothing when the Company name is missing', () => {
    expect(companyLabel({ role: Role.User, company: '  ' })).toBeNull();
    expect(companyLabel({ role: Role.User })).toBeNull();
  });
});
