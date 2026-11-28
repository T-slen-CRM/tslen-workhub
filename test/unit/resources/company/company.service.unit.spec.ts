import { CompanyService } from '../../../../src/resources/company/company.service';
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
});
