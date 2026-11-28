# Lock down `PATCH /users/:id` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop any logged-in user from editing other users' accounts. That
includes taking over an account by changing its password or email, and
escalating privileges through `role` or `companyId`.

**Architecture:** A pure policy function decides whether a caller may apply
a given update to a given target user. `UsersController.update` loads the
caller and the target fresh from the DB, runs the policy, and throws 403 on
denial. The existing Angular profile form sends the whole form (including
`role`, `companyId`, `isActive`) on every save, so the policy allows
privileged fields when their value is **unchanged** and only rejects
actual changes.

**Tech Stack:** NestJS 10, TypeORM, Jest (unit).

**Spec:** `docs/superpowers/specs/2026-11-27-platform-adoption-dashboard-design.md`,
section "Prerequisite: lock down `PATCH /users/:id`".

## Global Constraints

- Branch: `bugfix/lock-down-user-patch`, cut from `main`.
- Conventional Commits, scope `users`, no `Co-Authored-By` trailer, no Jira
  prefix (AGENTS.md).
- **Do not commit anything under `docs/`** (the user asked for this). Commit
  only code and tests.
- Node 24.19.0: `export NVM_DIR="$HOME/.nvm" && source "$NVM_DIR/nvm.sh" && nvm use 24.19.0`.
- Every behavior gets a failing test first (AGENTS.md TDD rule).
- File a Workhub task for this change before starting (memory:
  reference_workhub_task_tracking_workflow), and put it in the squash commit
  footer as `Task: <url>`.
- Squash the branch into one commit before merging. Ask the user before any
  push.

## Review Focus

1. **The full-form payload from the Angular profile page.** A user saving
   their own profile sends `role`, `companyId`, `isActive`, `chiefId` and
   others with their current values. That save must still succeed. Test it
   in Task 1 (`allows self-save of the full profile form unchanged`).
2. **An admin editing a user in another company** must get 403, even
   though their role is `admin`. Test it in Task 1.
3. **An admin resetting another user's password.** The spec says
   email/password changes need the caller to be that user, so this now
   returns 403. Mention it in the PR description as a behavior change. Test
   it in Task 1.
4. **A stale role in the JWT.** A user demoted from admin still holds an
   admin JWT for up to 240h. The controller loads the caller from the DB, so
   the policy uses the current role. Test it in Task 2.
5. **Managers.** The spec grants other-user edits to company `Admin` only.
   If managers edit employee profiles today, that stops working. Mention it
   in the PR description as a behavior change.

---

### Task 1: Update policy (pure function)

**Files:**
- Create: `src/resources/users/utils/user-update-policy.util.ts`
- Test: `test/unit/resources/users/user-update-policy.util.unit.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export type PolicyUser = Pick<Users, 'id' | 'role' | 'companyId' | 'email'>;
  export type UserUpdatePolicyResult = { allowed: true } | { allowed: false; reason: string };
  export function checkUserUpdatePolicy(
      caller: PolicyUser,
      target: PolicyUser,
      update: Partial<Record<string, unknown>>,
  ): UserUpdatePolicyResult;
  ```

Rules:
- `isSelf = caller.id === target.id`.
- `isCompanyAdmin = caller.role === Role.Admin && caller.companyId === target.companyId`.
- Neither one → deny `'not allowed to edit this user'`.
- `companyId` present and `!== target.companyId` → deny for everyone.
- `role` present and `!== target.role`: allowed only for `isCompanyAdmin
  && !isSelf`. Otherwise deny.
- `email` present and `!== target.email`: allowed only for `isSelf`.
- `password` present (any non-empty value): allowed only for `isSelf`.
- Everything else passes through.

- [ ] **Step 1: Write the failing tests**

  Test cases (each one asserts `allowed` plus, for denials, that `reason` is
  a non-empty string):
  - `denies a plain user editing another user in the same company`
  - `denies an admin editing a user in another company`
  - `allows self-save of the full profile form unchanged`. The update is
    `{ firstName: 'New', role: target.role, companyId: target.companyId,
    isActive: 1, chiefId: null }` with caller === target (role `user`).
  - `denies a user changing their own role` (`role: Role.Admin`)
  - `denies anyone changing companyId` (self, and same-company admin)
  - `allows a same-company admin to change another user's role`
  - `denies an admin changing another user's password`
  - `denies an admin changing another user's email`
  - `allows a user to change their own password`
  - `allows a user to change their own email`

- [ ] **Step 2: Run the tests and confirm they fail**

  Run: `npx jest --config test/jest-unit.json user-update-policy`
  Expected: FAIL, "Cannot find module".

- [ ] **Step 3: Implement `checkUserUpdatePolicy` per the rules above**

- [ ] **Step 4: Run the tests and confirm they pass**

  Run: `npx jest --config test/jest-unit.json user-update-policy`
  Expected: PASS, 10 tests.

- [ ] **Step 5: Commit**

  ```bash
  git add src/resources/users/utils/user-update-policy.util.ts test/unit/resources/users/user-update-policy.util.unit.spec.ts
  git commit -m "fix(users): add update permission policy"
  ```

### Task 2: Enforce the policy in `PATCH /users/:id`

**Files:**
- Modify: `src/resources/users/users.controller.ts` (the `update` handler, around lines 45-51)
- Modify: `src/resources/users/users.service.ts` (add `findPolicyUserById`)
- Test: `test/unit/resources/users/users.controller.unit.spec.ts`

**Interfaces:**
- Consumes: `checkUserUpdatePolicy` and `PolicyUser` from Task 1.
- Produces: `UsersService.findPolicyUserById(id: number): Promise<PolicyUser | null>`.
  It is a plain `findOne({ where: { id }, select: ['id','role','companyId','email'] })`,
  with no company scoping. The controller needs the raw row for both caller
  and target.

Change `update(@User() caller: Users, @Param('id') id, @Body() dto)`:
1. Load `callerRow = findPolicyUserById(caller.id)` and `targetRow =
   findPolicyUserById(id)`.
2. If `!targetRow` → `NotFoundException`.
3. If `!callerRow` → `UnauthorizedException`.
4. Run the policy. On denial → `ForbiddenException(reason)`.
5. Otherwise → the existing `usersService.update(id, dto)`.

- [ ] **Step 1: Write the failing tests** in the existing controller spec,
  mocking `UsersService` with `jasmine.createSpyObj`-style `jest.fn()`s, as
  that file already does:
  - `update rejects with ForbiddenException when the policy denies`. The
    caller is a `user` editing someone else. Assert that `usersService.update`
    was not called.
  - `update calls usersService.update when the policy allows`. Self-edit of
    `firstName`.
  - `update uses the caller's current DB role, not the JWT role`. The JWT
    user has `role: admin`, `findPolicyUserById(caller.id)` returns `role:
    user`, the target is another user in the same company. Expect
    `ForbiddenException`.
  - `update throws NotFoundException for an unknown target id`.

- [ ] **Step 2: Run the tests and confirm they fail**

  Run: `npx jest --config test/jest-unit.json users.controller`
  Expected: the 4 new tests fail.

- [ ] **Step 3: Implement `findPolicyUserById` and the controller change**

- [ ] **Step 4: Run the full unit suite and lint**

  Run: `npm run test:unit && npm run lint`
  Expected: all pass, no lint errors.

- [ ] **Step 5: Commit**

  ```bash
  git add src/resources/users/users.controller.ts src/resources/users/users.service.ts test/unit/resources/users/users.controller.unit.spec.ts
  git commit -m "fix(users): enforce update policy on PATCH /users/:id"
  ```

### Task 3: Manual smoke test and squash

- [ ] **Step 1:** Start the backend and frontend locally (`run` skill or
  `npm run start:dev` plus `ng serve`). As a non-admin user, save your own
  profile. Expect success. As that user, send `PATCH /users/<another id>` with
  `curl` and a `{"firstName":"x"}` body. Expect 403.
- [ ] **Step 2:** Squash into one commit, `fix(users): block cross-account
  edits via PATCH /users/:id`, with a body listing the two behavior changes
  (admins can no longer reset other users' passwords or emails; managers can
  no longer edit others) and the `Task:` footer.
- [ ] **Step 3:** Ask the user about a code review (global CLAUDE.md), then
  ask before pushing or merging.
