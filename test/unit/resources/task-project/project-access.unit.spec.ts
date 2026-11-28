import { Role } from '@tslen-workhub/shared';
import { Caller } from '../../../../src/common/access/access.types';
import {
    effectiveProjectLevel,
    meetsLevel,
    PROJECT_LEVEL_RANK,
    ProjectAccessInfo,
} from '../../../../src/resources/task-project/project-access';

const user: Caller = { id: 1, role: Role.User, companyId: 1, email: 'u@example.com' };
const manager: Caller = { id: 2, role: Role.Manager, companyId: 1, email: 'm@example.com' };
const admin: Caller = { id: 3, role: Role.Admin, companyId: 1, email: 'a@example.com' };
const otherAdmin: Caller = { id: 4, role: Role.Admin, companyId: 2, email: 'o@example.com' };

const member = (level: ProjectAccessInfo['level']): ProjectAccessInfo => ({ companyId: 1, isMember: true, level });
const nonMember: ProjectAccessInfo = { companyId: 1, isMember: false, level: null };

describe('PROJECT_LEVEL_RANK', () => {
    it('orders read < write < admin', () => {
        expect(PROJECT_LEVEL_RANK).toEqual({ read: 1, write: 2, admin: 3 });
    });
});

describe('effectiveProjectLevel', () => {
    it('member with read → read', () => {
        expect(effectiveProjectLevel(user, member('read'))).toBe('read');
    });

    it('member with null permission → write', () => {
        expect(effectiveProjectLevel(user, member(null))).toBe('write');
    });

    it('member with admin → admin', () => {
        expect(effectiveProjectLevel(manager, member('admin'))).toBe('admin');
    });

    it('non-member manager → null', () => {
        expect(effectiveProjectLevel(manager, nonMember)).toBeNull();
    });

    it('non-member admin of the same company → admin', () => {
        expect(effectiveProjectLevel(admin, nonMember)).toBe('admin');
    });

    it('admin of the same company who is a read member → admin', () => {
        expect(effectiveProjectLevel(admin, member('read'))).toBe('admin');
    });

    it('admin of another company → null', () => {
        expect(effectiveProjectLevel(otherAdmin, nonMember)).toBeNull();
    });

    it('admin when the project has no company → null', () => {
        expect(effectiveProjectLevel(admin, { companyId: null, isMember: false, level: null })).toBeNull();
    });
});

describe('meetsLevel', () => {
    it('null never meets anything', () => {
        expect(meetsLevel(null, 'read')).toBe(false);
    });

    it('compares by rank', () => {
        expect(meetsLevel('read', 'read')).toBe(true);
        expect(meetsLevel('read', 'write')).toBe(false);
        expect(meetsLevel('write', 'read')).toBe(true);
        expect(meetsLevel('write', 'admin')).toBe(false);
        expect(meetsLevel('admin', 'admin')).toBe(true);
    });
});
