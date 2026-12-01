import { CompanyService } from '../../../../src/resources/company/company.service';
import { CompanyRepository } from '../../../../src/resources/company/company.repository';
import { ForbiddenException } from '@nestjs/common';
import { TestBed } from '@automock/jest';

describe('CompanyService', () => {
    let service: CompanyService;

    beforeEach(async () => {
        const { unit } = TestBed.create(CompanyService).compile();
        service = unit;
    });

    it('should be defined', () => {
        expect(service).toBeDefined();
    });

    it('has an errorService wired (not null) so base error paths cannot throw on null', () => {
        const wired = (service as unknown as { errorService: unknown }).errorService;
        expect(wired).toBeDefined();
        expect(wired).not.toBeNull();
    });

    describe('update', () => {
        it('sanitizes the body against the ids the company already owns, then saves', async () => {
            const { unit, unitRef } = TestBed.create(CompanyService).compile();
            const repository = unitRef.get(CompanyRepository) as jest.Mocked<CompanyRepository>;
            repository.findOneWithChildIds.mockResolvedValue({ ruleIds: [10], schedulerIds: [20] });
            repository.findOne.mockResolvedValue({ id: 1, name: 'old' } as never);
            repository.save.mockImplementation(async (d) => d as never);

            const out = await unit.update(1, {
                id: 9, name: 'new', usersGroups: [{ id: 5 }],
                companyDaysOffRules: [{ id: 10, companyId: 2, hospital: 3 }],
            });

            expect(out).toMatchObject({ id: 1, name: 'new', companyDaysOffRules: [{ id: 10, companyId: 1, hospital: 3 }] });
            expect((out as unknown as Record<string, unknown>).usersGroups).toBeUndefined();
        });

        it('rejects a foreign rule id with 403 and saves nothing', async () => {
            const { unit, unitRef } = TestBed.create(CompanyService).compile();
            const repository = unitRef.get(CompanyRepository) as jest.Mocked<CompanyRepository>;
            repository.findOneWithChildIds.mockResolvedValue({ ruleIds: [10], schedulerIds: [] });
            await expect(unit.update(1, { companyDaysOffRules: [{ id: 99 }] })).rejects.toBeInstanceOf(ForbiddenException);
            expect(repository.save).not.toHaveBeenCalled();
        });
    });

    describe('setAgentAccess', () => {
        it('stores the switch and returns its new state', async () => {
            const { unit, unitRef } = TestBed.create(CompanyService).compile();
            const repository = unitRef.get(CompanyRepository) as jest.Mocked<CompanyRepository>;
            repository.setAgentAccess.mockResolvedValue(undefined);

            const result = await unit.setAgentAccess(3, false);

            expect(repository.setAgentAccess).toHaveBeenCalledWith(3, false);
            expect(result).toEqual({ agentAccess: false });
        });
    });
});
