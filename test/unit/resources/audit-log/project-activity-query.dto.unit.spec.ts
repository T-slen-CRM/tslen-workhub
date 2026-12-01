import 'reflect-metadata';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { ProjectActivityQueryDto } from '../../../../src/resources/audit-log/dto/project-activity-query.dto';

describe('ProjectActivityQueryDto', () => {
    it('turns query strings into a Date and a number', async () => {
        const dto = plainToInstance(ProjectActivityQueryDto, { since: '2026-11-01T00:00:00Z', taskId: '7' });

        expect(await validate(dto)).toHaveLength(0);
        expect(dto.since).toEqual(new Date('2026-11-01T00:00:00Z'));
        expect(dto.taskId).toBe(7);
    });

    it('accepts no filters', async () => {
        expect(await validate(plainToInstance(ProjectActivityQueryDto, {}))).toHaveLength(0);
    });

    it('rejects a date that is not a date', async () => {
        const errors = await validate(plainToInstance(ProjectActivityQueryDto, { since: 'yesterday-ish' }));
        expect(errors.map((e) => e.property)).toContain('since');
    });

    it('rejects a task id that is not a whole number', async () => {
        const errors = await validate(plainToInstance(ProjectActivityQueryDto, { taskId: 'abc' }));
        expect(errors.map((e) => e.property)).toContain('taskId');
    });
});
