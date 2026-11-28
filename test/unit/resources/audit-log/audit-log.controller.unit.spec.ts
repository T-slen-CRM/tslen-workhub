import { TestBed } from '@automock/jest';
import { Role } from '@tslen-workhub/shared';
import { AuditLogController } from '../../../../src/resources/audit-log/audit-log.controller';
import { AuditLogService } from '../../../../src/resources/audit-log/audit-log.service';
import { AuditLog } from '../../../../src/resources/audit-log/entities/audit-log.entity';
import { Caller } from '../../../../src/common/access/access.types';

const admin: Caller = { id: 1, role: Role.Admin, companyId: 7, email: 'a@example.com' };
const superadmin: Caller = { id: 2, role: Role.Superadmin, companyId: 7, email: 's@example.com' };

describe('AuditLogController', () => {
    it('findRecent scopes an admin to their own company', async () => {
        const { unit, unitRef } = TestBed.create(AuditLogController).compile();
        const service = unitRef.get(AuditLogService);
        const rows = [{ id: 1 }] as AuditLog[];
        service.findRecent.mockResolvedValue(rows);

        expect(await unit.findRecent(admin, {})).toBe(rows);
        expect(service.findRecent).toHaveBeenCalledWith({ userIds: undefined, resourceTypes: undefined }, 7);
    });

    it('passes "all" for a superadmin', async () => {
        const { unit, unitRef } = TestBed.create(AuditLogController).compile();
        const service = unitRef.get(AuditLogService);
        service.findRecent.mockResolvedValue([]);

        await unit.findRecent(superadmin, {});

        expect(service.findRecent).toHaveBeenCalledWith({ userIds: undefined, resourceTypes: undefined }, 'all');
    });

    it('passes userIds/resourceTypes query params through to the service', async () => {
        const { unit, unitRef } = TestBed.create(AuditLogController).compile();
        const service = unitRef.get(AuditLogService);
        service.findRecent.mockResolvedValue([]);

        await unit.findRecent(admin, { userIds: [3, 5], resourceTypes: ['Tasks'] });

        expect(service.findRecent).toHaveBeenCalledWith({ userIds: [3, 5], resourceTypes: ['Tasks'] }, 7);
    });
});
