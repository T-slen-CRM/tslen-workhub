---
status: accepted
---

# Superadmin belongs to no Company

Many Companies share one server, and the platform operator needs to see across all of them. We made Superadmin a role with no Company of its own (`companyId` is null). It reads everything, writes only as if it were the Company admin of the record's Company, and is refused on every create, because creates take their Company from the Caller and a Superadmin has none. Superadmin accounts are created only by a CLI script as fresh, dedicated accounts. An existing employee is never promoted, because promoting would null their Company and leave their posts, events and projects without an owner.

## Considered Options

- **Superadmin keeps a home Company.** Rejected: every create by a Superadmin would silently land in that one Company, and the operator identity would be mixed up with an employee identity in the audit log.
- **Creates take an explicit target Company.** Deferred: no Superadmin UI exists yet to need it. Add a route-specific target parameter only when one does.

## Consequences

- A Superadmin can't create anything (posts, projects, users) until a route deliberately accepts a target Company.
- Superadmin by-id reads work everywhere, but list routes refuse a Superadmin (403) until a Superadmin UI needs cross-Company lists. Adding them means an unscoped branch in every Company-scoped list query.
- Removing Superadmin access means deactivating that account, not changing a user's role back.
