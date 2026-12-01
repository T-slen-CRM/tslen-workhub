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

### Who works for a user

**API token**:
A secret a user creates to let a program act for them, either read-only or read-write; it never grants more than its owner has, and revoking it stops only that program.
_Avoid_: API key, access key

**Agent**:
A program, usually an AI tool, acting in the app through one API token; it is a Caller with exactly its owner's access, and the history names both the Agent and its owner.
_Avoid_: Bot, bot user, integration

### How work is tracked

**Project key**:
The short uppercase code of one Project, unique within its Company and fixed once set, that prefixes its Task keys.
_Avoid_: Project code, prefix, slug

**Task key**:
A task's readable name, its Project key and a number never reused in that Project (`WEB-42`); a task moved to another Project gets a new Task key, and the old one still leads to it.
_Avoid_: Task ID, ticket number

**Hold**:
A task status meaning people chose to pause it; it says nothing about what the task waits for.
_Avoid_: Blocked, paused

**Blocker**:
Something a task waits for before work can go on: another task until it is done, a person until they or anyone who can edit the task clears it, or a date until it arrives.
_Avoid_: Dependency, hold, link

**Workable task**:
A task that is neither done nor on Hold and has no open Blocker.
_Avoid_: Ready, available, unblocked

**Activity**:
The history of changes to the tasks, phases and comments of a Project, shown to its Project members.
_Avoid_: Audit log (that is the whole Company's record, for Company admins), changelog, feed
