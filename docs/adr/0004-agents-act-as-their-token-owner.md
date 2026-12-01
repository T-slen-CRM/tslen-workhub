---
status: accepted
---

# Agents act as their token owner's Caller

AI tools reach a Company's tasks over MCP and the external API. We decided an Agent has no user of its own: it acts through one API token as the Caller of the token's owner, with exactly that owner's role, Company, Project membership and active status, checked on every call. The history records both the owner and the token, so it reads "Claude Code (for Ada) closed WEB-42". A token is either read-only or read-write, may expire, and Agents can never delete anything. A Company admin switches Agent access on for the Company, and while it is off every token of that Company is refused.

## Considered Options

- **Bot users per tool** (separate accounts with their own roles and Project membership). Rejected: each bot would be a second identity to keep in step with a person's access, and a bot left in a Project after its owner leaves would keep the access the owner lost.
- **Tokens with fine-grained per-Project scopes.** Deferred: read-only versus read-write covers the cases we have. Narrow scopes can come later without changing who the Agent acts as.

## Consequences

- An Agent never sees more than its owner does, and losing a person's access stops all their Agents at once.
- Audit and Activity entries carry the token, so a token must not be hard-deleted while history points to it; revoking marks it revoked.
