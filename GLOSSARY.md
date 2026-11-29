# Workhub

A work-management app (tasks, projects, calendar, chat, calls) where many
Companies share one server and must never see each other's data.

## Language

### Who acts

**Company**:
The unit of isolation: an organisation whose users, projects and records are invisible to every other Company on the same server.
_Avoid_: Tenant, organisation, workspace

**Caller**:
The user making the current request or socket message, as they stand right now (current role, Company and active status), not as their login token remembers them.
_Avoid_: Current user, session user

**Active user**:
A user who is enabled and whose last day in the Company has not yet passed; anyone else is treated as having no access at all.
_Avoid_: Enabled user, live user

**Company admin**:
The `admin` role: the top of exactly one Company, with no power over any other Company.
_Avoid_: Admin (unqualified), owner

**Manager**:
A staff role below Company admin within one Company; needs Project membership like any other user to work in a Project.

**Staff**:
The Company admins and Managers of one Company, taken together.
_Avoid_: Management, privileged users

**Superadmin**:
A platform operator role that belongs to no Company; reads across all Companies and writes only as if it were the Company admin of the record's Company.
_Avoid_: Root, system admin, god mode

**Impersonation**:
A Company admin acting in the app as another Active user of the same Company who is not a Company admin.
_Avoid_: Change user, switch user, login as

### What is owned

**Project member**:
A user listed in a Project's membership at one level: `read` (view), `write` (edit its tasks, phases, comments and attachments) or `admin` (edit the Project and its members).
_Avoid_: Participant, collaborator

**Job position**:
A title from one Company's own list of positions, held by users of that Company only.
_Avoid_: Role (that word means the access role), title

### How people talk

**Direct chat**:
The private message thread between exactly two users of one Company.
_Avoid_: Chat room, room, conversation

**Call**:
A live audio/video session between exactly two users of one Company, started from the app.
_Avoid_: Room, 1:1 meeting

**Call invite**:
One user's request to start a Call with another; it is pending until the callee accepts, rejects or lets it expire.
_Avoid_: Ring, incoming call (that is the callee's view of it)

**Meeting**:
A live audio/video session reached through a meeting link, open to its host, the attendees of its event and anyone holding the link.
_Avoid_: Room, call
