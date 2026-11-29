import { Role } from '@tslen-workhub/shared';
import { environment } from '../../environments/environment';

export interface ShellNavItem {
  id: string;
  /** Translation key. */
  title: string;
  /** Material Symbols ligature name. */
  icon: string;
  url: string;
  /** Opens outside the app, in a new tab. */
  external?: boolean;
  /** Roles that see this item; omitted means everyone who sees its group. */
  roles?: readonly Role[];
}

export interface ShellNavGroup {
  id: string;
  /** Translation key. */
  title: string;
  /** Roles that see this group; omitted means everyone. */
  roles?: readonly Role[];
  items: readonly ShellNavItem[];
}

// "Work", not "Workspace": the glossary reserves workspace-like words for
// Company (ADR 0002).
const NAV_GROUPS: readonly ShellNavGroup[] = [
  {
    id: 'work',
    title: 'navigation.work',
    items: [
      { id: 'main-wall', title: 'navigation.main_wall', icon: 'home', url: '/pages/main-wall' },
      { id: 'personal-schedule', title: 'navigation.personal_schedule', icon: 'event', url: '/pages/personal-schedule' },
      { id: 'common-schedule', title: 'navigation.company_calendar', icon: 'calendar_month', url: '/pages/common-schedule' },
      { id: 'tasks-manager', title: 'navigation.tasks_manager', icon: 'task_alt', url: '/pages/tasks-manager' },
      { id: 'manage-users', title: 'navigation.people', icon: 'group', url: '/pages/manage-users' },
      { id: 'tslen-meet', title: 'navigation.tslen_meet', icon: 'videocam', url: '/pages/live-kit' },
      { id: 'google-meet', title: 'navigation.meet', icon: 'video_call', url: '/pages/meet' },
      { id: 'ip-checker', title: 'navigation.ip_checker', icon: 'travel_explore', url: environment.ipCheckerUrl, external: true },
    ],
  },
  {
    id: 'admin',
    title: 'navigation.admin_group',
    // Company admin and Manager only; a Superadmin has no Company to administer.
    roles: [Role.Admin, Role.Manager],
    items: [
      { id: 'pending', title: 'navigation.pending', icon: 'pending_actions', url: '/admin/pending' },
      { id: 'company-rules', title: 'navigation.company_rules', icon: 'gavel', url: '/admin/company-rules' },
      { id: 'inventory', title: 'navigation.inventory', icon: 'inventory_2', url: '/admin/inventory' },
      { id: 'audit-log', title: 'navigation.audit_log', icon: 'history', url: '/admin/audit-log', roles: [Role.Admin] },
    ],
  },
];

/** The sidebar groups and items the given role may see. */
export function visibleNavGroups(role: Role | undefined): ShellNavGroup[] {
  const allowed = (roles?: readonly Role[]) => !roles || (!!role && roles.includes(role));
  return NAV_GROUPS.filter((g) => allowed(g.roles))
    .map((g) => ({ ...g, items: g.items.filter((i) => allowed(i.roles)) }))
    .filter((g) => g.items.length > 0);
}

export type CompanyLabel = { kind: 'company'; name: string } | { kind: 'platform' };

/**
 * What the top bar shows as the current context: the Caller's Company, or a
 * platform label for a Superadmin, who belongs to no Company (ADR 0001).
 * Read-only: a user belongs to exactly one Company, so there is nothing to switch.
 */
export function companyLabel(caller: { role?: Role; company?: string | null }): CompanyLabel | null {
  if (caller.role === Role.Superadmin) {
    return { kind: 'platform' };
  }
  const name = caller.company?.trim();
  return name ? { kind: 'company', name } : null;
}
