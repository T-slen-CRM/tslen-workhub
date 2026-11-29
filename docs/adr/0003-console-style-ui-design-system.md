---
status: accepted
---

# Console-style UI on Material 3, without Bootstrap

The web app's look came from a purchased Bootstrap 4 admin template ("pcoded"), with Angular Material bolted on beside it, so two design systems fought over buttons, cards and spacing, and dark mode was a hand-maintained override. We are rebuilding it as a dense, cloud-console-style UI: the structure of the Google Cloud Console (collapsible left nav, slim top bar, a breadcrumb/title/actions header on every page) with the flat, neutral, data-dense surfaces of the Cloudflare dashboard. Angular Material 3 is the only design system: one custom theme, seeded from our own indigo accent, exposes `--mat-sys-*` tokens that everything else (ag-Grid included) reads, so light and dark mode are one theme with two colour schemes. Bootstrap, ng-bootstrap and feather-icons are removed page by page and uninstalled once nothing uses them.

## Decisions

- **Own shell, not a reskin.** The pcoded layout and its configuration panel are deleted, replaced by a `mat-sidenav`/`mat-toolbar` shell. Its RTL and boxed-layout options go with it.
- **GCP-style shell layout.** A full-width top bar (menu toggle, logo, Company label, search space, notifications, account) sits above a left nav that collapses to an icon rail. Every page opens with breadcrumbs, title, description, actions and optional tabs, and tables sit in a bordered card with their own filter toolbar. This was chosen by prototype over a full-height Cloudflare-style sidebar and over an icon rail with a per-section page panel. The nav's first group is labelled "Work", not "Workspace", because the glossary reserves that word for Company.
- **Tokens are the single source of styling.** Colour, type and density come from the Material 3 theme. Component styles use `--mat-sys-*` variables, never literal hex values or Bootstrap classes.
- **Inter and Material Symbols, self-hosted.** Google Sans, which the GCP look is built on, isn't licensed for public use. Self-hosting means no calls to third-party font CDNs. Exception: the Font Awesome kit (a few legacy icons) still loads from its CDN; it was out of this effort's scope and can be self-hosted or replaced with Material Symbols later.
- **Console density.** Material 3 density `-2` for controls and compact ag-Grid rows, because most pages are tables.
- **ag-Grid is themed through its Theming API** (`themeQuartz`), set once in the shared table component and fed from the Material tokens.
- **The top bar shows the Company read-only.** A user belongs to exactly one Company (a Superadmin to none, see ADR 0001), so there is nothing to switch. The GCP-style project switcher is deliberately not copied.
- **The call UI is out of scope.** The pre-join lobby, meeting room, call dialogs and guest meeting page keep their own Meet-style design. Only their accent colour and font are linked to the new theme.

## Considered Options

- **Reskin the pcoded template.** Rejected: its layout options and Bootstrap-era SCSS are what made the styling inconsistent. Keeping them would lock that in.
- **Keep Bootstrap for its grid and utility classes only.** Rejected: it leaves two sources of spacing and typography forever. Layout uses CSS grid/flex in component styles instead.
- **Remove Bootstrap up front.** Rejected: it would break about half the templates at once. Removing it page by page lets each page move over in its own PR.
- **Copy GCP or Cloudflare exactly, including their accent colours.** Rejected: the app would look like an imitation of another product, not its own.

## Consequences

- Until the last page is migrated, Bootstrap and Material coexist. A page counts as migrated only when its template has no Bootstrap classes and no feather icons left.
- New UI must use the shared page header and Material components. A new Bootstrap class or literal colour in a component style is a regression.
- Global search has space in the top bar but is not part of this effort.
