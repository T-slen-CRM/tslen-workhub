import { Role } from '@tslen-workhub/shared';
import { canImpersonate } from './can-impersonate.util';

describe('canImpersonate', () => {
  const users = [
    { id: 1, role: Role.Admin },
    { id: 2, role: Role.User },
    { id: 3, role: Role.Manager },
  ];

  it('Company admin may impersonate a non-admin colleague', () => {
    expect(canImpersonate({ id: 1, role: Role.Admin }, 2, users)).toBeTrue();
    expect(canImpersonate({ id: 1, role: Role.Admin }, 3, users)).toBeTrue();
  });

  it('never for a Manager or a regular user', () => {
    expect(canImpersonate({ id: 3, role: Role.Manager }, 2, users)).toBeFalse();
    expect(canImpersonate({ id: 2, role: Role.User }, 3, users)).toBeFalse();
  });

  it('never onto a Company admin, oneself, or an unknown user', () => {
    expect(canImpersonate({ id: 9, role: Role.Admin }, 1, users)).toBeFalse();
    expect(canImpersonate({ id: 1, role: Role.Admin }, 1, users)).toBeFalse();
    expect(canImpersonate({ id: 1, role: Role.Admin }, 42, users)).toBeFalse();
    expect(canImpersonate({ id: 1, role: Role.Admin }, undefined, users)).toBeFalse();
  });
});
