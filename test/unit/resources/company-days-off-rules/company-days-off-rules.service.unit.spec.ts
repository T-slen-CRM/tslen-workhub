import { TestBed } from '@automock/jest';
import { CompanyDaysOffRulesRepository } from '../../../../src/resources/company-days-off-rules/company-days-off-rules.repository';
import {
    CompanyDaysOffRulesService
} from '../../../../src/resources/company-days-off-rules/company-days-off-rules.service';

describe('CompanyDaysOffRulesService', () => {
    let service: CompanyDaysOffRulesService;

    beforeEach(async () => {
        const { unit } = TestBed.create(CompanyDaysOffRulesService).compile();
        service = unit;
    });

    it('should be defined', () => {
        expect(service).toBeDefined();
    });

    describe('update', () => {
        it('persists only allowlisted columns and never changes companyId', async () => {
            const { unit, unitRef } = TestBed.create(CompanyDaysOffRulesService).compile();
            const repository = unitRef.get(CompanyDaysOffRulesRepository) as jest.Mocked<CompanyDaysOffRulesRepository>;
            repository.findOne.mockResolvedValue({ id: 5, companyId: 1, home: 1 } as never);
            repository.save.mockImplementation(async (d) => d as never);

            const out = await unit.update(5, { id: 9, companyId: 2, company: { id: 2 }, home: 4 });

            expect(out).toMatchObject({ id: 5, companyId: 1, home: 4 });
            expect((out as unknown as Record<string, unknown>).company).toBeUndefined();
        });
    });
});
