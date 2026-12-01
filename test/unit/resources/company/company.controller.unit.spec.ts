import { CompanyController } from '../../../../src/resources/company/company.controller';
import { CompanyService } from '../../../../src/resources/company/company.service';
import { TestBed } from '@automock/jest';
import { Company } from '../../../../src/resources/company/entities/company.entity';
import { ACCESS_KEY } from '../../../../src/common/access/access.decorators';
import { ROLES_KEY } from '../../../../src/common/guards/roles/roles.decorator';

describe('CompanyController', () => {
    let controller: CompanyController;
    let companyService: jest.Mocked<CompanyService>;

    const mockedCompany = { id: 1, name: 'test' } as Company;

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

    it('delegates the update to the service with the URL id', async () => {
        companyService.update.mockResolvedValue(mockedCompany);
        const result = await controller.update(1, mockedCompany);
        expect(companyService.update).toHaveBeenCalledWith(1, mockedCompany);
        expect(result).toEqual(mockedCompany);
    });

    it('declares write access on the company resource (guard decides, not the controller)', () => {
        const spec = Reflect.getMetadata(ACCESS_KEY, CompanyController.prototype.update);
        expect(spec).toMatchObject({ resource: 'company', action: 'write' });
        expect(Reflect.getMetadata(ROLES_KEY, CompanyController.prototype.update)).toBeUndefined();
    });

    describe('setAgentAccess', () => {
        it('switches Agent access for the company in the URL', async () => {
            companyService.setAgentAccess.mockResolvedValue({ agentAccess: true });

            const result = await controller.setAgentAccess(1, { enabled: true });

            expect(companyService.setAgentAccess).toHaveBeenCalledWith(1, true);
            expect(result).toEqual({ agentAccess: true });
        });

        it('declares write access on the company resource, so only its admin can change it', () => {
            const spec = Reflect.getMetadata(ACCESS_KEY, CompanyController.prototype.setAgentAccess);
            expect(spec).toMatchObject({ resource: 'company', action: 'write' });
        });
    });
});
