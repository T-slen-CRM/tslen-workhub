import { sanitizeCompanyDaysOffRuleUpdate } from '../../../../src/resources/company-days-off-rules/company-days-off-rules-write.sanitizer';

describe('sanitizeCompanyDaysOffRuleUpdate', () => {
    it('keeps only the scalar rule columns', () => {
        const out = sanitizeCompanyDaysOffRuleUpdate(
            { hospital: 1, timeOff: 2, vocation: 3, transfer: 4, home: 5, useScheduler: 1, resetYearly: 0, bogus: 9 },
            7
        );
        expect(out).toEqual({ id: 7, hospital: 1, timeOff: 2, vocation: 3, transfer: 4, home: 5, useScheduler: 1, resetYearly: 0 });
    });

    it('drops companyId and the nested company so the row cannot be re-parented', () => {
        const out = sanitizeCompanyDaysOffRuleUpdate({ companyId: 2, company: { id: 2, name: 'x' }, home: 3 }, 7);
        expect(out).toEqual({ id: 7, home: 3 });
        expect(out).not.toHaveProperty('companyId');
        expect(out).not.toHaveProperty('company');
    });

    it('applies the URL id last, never the body id', () => {
        expect(sanitizeCompanyDaysOffRuleUpdate({ id: 99, home: 1 }, 7).id).toBe(7);
    });

    it('tolerates a non-object body', () => {
        expect(sanitizeCompanyDaysOffRuleUpdate(null, 7)).toEqual({ id: 7 });
    });
});
