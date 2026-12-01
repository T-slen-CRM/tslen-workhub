// What an API token may do. See docs/adr/0004-agents-act-as-their-token-owner.md.
// No scope allows deleting anything.
export enum ApiTokenScope {
  ReadOnly = 'read-only',
  ReadWrite = 'read-write',
}

// The expiry choices the token form offers, in days. Leaving it out means
// the token never expires.
export const API_TOKEN_EXPIRY_DAYS = [30, 90, 365] as const;
export type ApiTokenExpiryDays = (typeof API_TOKEN_EXPIRY_DAYS)[number];
