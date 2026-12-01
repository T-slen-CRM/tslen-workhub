import { ForbiddenException } from '@nestjs/common';
import { sanitizeCompanyUpdate } from '../../../../src/resources/company/company-write.sanitizer';

const owned = { ruleIds: new Set([10, 11]), schedulerIds: new Set([20]) };

describe('sanitizeCompanyUpdate', () => {
    it('keeps name, country and drops everything else at top level', () => {
        const out = sanitizeCompanyUpdate(
            { id: 99, name: 'Acme', country: 'PL', usersGroups: [{ id: 1 }], extra: 1 },
            1, owned
        );
        expect(out).toEqual({ id: 1, name: 'Acme', country: 'PL' });
    });

    it('applies the URL id last, never the body id', () => {
        expect(sanitizeCompanyUpdate({ id: 2 }, 1, owned).id).toBe(1);
    });

    it('forces companyId on rules and schedulers and drops nested objects', () => {
        const out = sanitizeCompanyUpdate({
            companyDaysOffRules: [{ id: 10, companyId: 2, hospital: 5, company: { id: 2 }, bogus: 1 }, { companyId: 2, home: 3 }],
            daysOffSchedulers: [{ id: 20, companyId: 2, requestType: 'home', timeCoefficient: 1.5, repeatBy: 'month', company: { id: 2 } }],
        }, 1, owned);
        expect(out.companyDaysOffRules).toEqual([
            { id: 10, companyId: 1, hospital: 5 },
            { companyId: 1, home: 3 },
        ]);
        expect(out.daysOffSchedulers).toEqual([
            { id: 20, companyId: 1, requestType: 'home', timeCoefficient: 1.5, repeatBy: 'month' },
        ]);
    });

    it('403 for a rule id that belongs to another company', () => {
        expect(() => sanitizeCompanyUpdate({ companyDaysOffRules: [{ id: 77 }] }, 1, owned)).toThrow(ForbiddenException);
    });

    it('403 for a scheduler id that belongs to another company', () => {
        expect(() => sanitizeCompanyUpdate({ daysOffSchedulers: [{ id: 77 }] }, 1, owned)).toThrow(ForbiddenException);
    });

    it('omits arrays that were not sent and tolerates non-object body', () => {
        expect(sanitizeCompanyUpdate({ name: 'x' }, 1, owned)).toEqual({ id: 1, name: 'x' });
        expect(sanitizeCompanyUpdate(null, 1, owned)).toEqual({ id: 1 });
    });

    // Agent access has its own route (PATCH /company/:id/agent-access), so a
    // stale full-company save from the rules page can't flip it back.
    it('drops agentAccess from a general company update', () => {
        const out = sanitizeCompanyUpdate({ name: 'Acme', agentAccess: true }, 1, { ruleIds: new Set(), schedulerIds: new Set() });
        expect(out).not.toHaveProperty('agentAccess');
    });
});
