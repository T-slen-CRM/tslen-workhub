import { CompanyController } from '../../../../src/resources/company/company.controller';
import { CompanyService } from '../../../../src/resources/company/company.service';
import { TestBed } from '@automock/jest';
import { Company } from '../../../../src/resources/company/entities/company.entity';
import { Users } from '../../../../src/resources/users/entities/users.entity';
import { Role } from '@tslen-workhub/shared';
import { ForbiddenException } from '@nestjs/common';

describe('CompanyController', () => {
    let controller: CompanyController;
    let companyService: jest.Mocked<CompanyService>;

    const mockedCompany = { id: 1, name: 'test' } as Company;
    const managerSameCompany = { id: 5, role: Role.Manager, companyId: 1 } as Users;
    const managerOtherCompany = { id: 6, role: Role.Manager, companyId: 2 } as Users;
    const adminOtherCompany = { id: 7, role: Role.Admin, companyId: 2 } as Users;
    const adminNoCompany = { id: 8, role: Role.Admin, companyId: null } as Users;

    beforeEach(async () => {
        const { unit, unitRef } = TestBed.create(CompanyController).compile();
        controller = unit;
        companyService = unitRef.get(CompanyService);
    });

    it('should be defined', () => {
        expect(controller).toBeDefined();
    });

    it('should call companyService.create', async () => {
        companyService.create.mockResolvedValue(mockedCompany);
        const result = await controller.create(mockedCompany);
        expect(companyService.create).toHaveBeenCalledWith(mockedCompany);
        expect(result).toEqual(mockedCompany);
    });

    it('lets a same-company manager update their own company', async () => {
        companyService.update.mockResolvedValue(mockedCompany);
        const result = await controller.update(managerSameCompany, 1, mockedCompany);
        expect(companyService.update).toHaveBeenCalledWith(1, mockedCompany);
        expect(result).toEqual(mockedCompany);
    });

    it('forbids a manager editing a different company (cross-tenant)', () => {
        expect(() => controller.update(managerOtherCompany, 1, mockedCompany)).toThrow(ForbiddenException);
        expect(companyService.update).not.toHaveBeenCalled();
    });

    it('lets an admin edit any company (company-agnostic super-admin), incl. with no companyId', async () => {
        companyService.update.mockResolvedValue(mockedCompany);
        await controller.update(adminOtherCompany, 1, mockedCompany);
        await controller.update(adminNoCompany, 1, mockedCompany);
        expect(companyService.update).toHaveBeenCalledTimes(2);
    });
});
