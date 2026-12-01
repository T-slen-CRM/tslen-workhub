import { TestBed } from '@automock/jest';
import { ProjectActivityController } from '../../../../src/resources/audit-log/project-activity.controller';
import { AuditLogService } from '../../../../src/resources/audit-log/audit-log.service';
import { ACCESS_KEY } from '../../../../src/common/access/access.decorators';

describe('ProjectActivityController', () => {
    it('reads the Activity of the Project in the URL with the query filters', async () => {
        const { unit, unitRef } = TestBed.create(ProjectActivityController).compile();
        const service = unitRef.get(AuditLogService);
        service.findProjectActivity.mockResolvedValue([]);
        const since = new Date('2026-11-01T00:00:00.000Z');

        await unit.findActivity(3, { since, taskId: 7 });

        expect(service.findProjectActivity).toHaveBeenCalledWith(3, { since, taskId: 7 });
    });

    it('is guarded by the projectActivity read policy (404 for non-members)', () => {
        const spec = Reflect.getMetadata(ACCESS_KEY, ProjectActivityController.prototype.findActivity);
        expect(spec).toMatchObject({ resource: 'projectActivity', action: 'read' });
    });
});
