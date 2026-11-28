import { TestBed } from '@automock/jest';
import { Role } from '@tslen-workhub/shared';
import { JobPositionController } from '../../../../src/resources/job-position/job-position.controller';
import { JobPositionService } from '../../../../src/resources/job-position/job-position.service';
import { JobPosition } from '../../../../src/resources/job-position/entities/job-position.entity';
import { CreateJobPositionDto } from '../../../../src/resources/job-position/dto/create-job-position.dto';
import { Caller } from '../../../../src/common/access/access.types';

const admin: Caller = { id: 1, role: Role.Admin, companyId: 7, email: 'a@example.com' };
const superadmin: Caller = { id: 2, role: Role.Superadmin, companyId: 7, email: 's@example.com' };

describe('JobPositionController', () => {
    const position = { id: 1, title: 'test', companyId: 7 } as JobPosition;

    function setup () {
        const { unit, unitRef } = TestBed.create(JobPositionController).compile();
        return { controller: unit, service: unitRef.get(JobPositionService) };
    }

    it('create keeps only the title and forces the caller company', async () => {
        const { controller, service } = setup();
        service.create.mockResolvedValue(position);

        const result = await controller.create(admin, {
            id: 99, title: 'Dev', companyId: 2, users: [{ id: 5 }],
        } as unknown as CreateJobPositionDto);

        expect(service.create).toHaveBeenCalledWith({ title: 'Dev', companyId: 7 });
        expect(result).toBe(position);
    });

    it('findAll lists the caller company positions', async () => {
        const { controller, service } = setup();
        service.findAllForCompany.mockResolvedValue([position]);

        expect(await controller.findAll(admin)).toEqual([position]);
        expect(service.findAllForCompany).toHaveBeenCalledWith(7);
    });

    it('findAll passes "all" for a superadmin', async () => {
        const { controller, service } = setup();
        service.findAllForCompany.mockResolvedValue([]);

        await controller.findAll(superadmin);

        expect(service.findAllForCompany).toHaveBeenCalledWith('all');
    });
});
