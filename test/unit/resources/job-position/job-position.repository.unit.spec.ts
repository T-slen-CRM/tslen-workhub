import { Repository } from 'typeorm';
import { JobPositionRepository } from '../../../../src/resources/job-position/job-position.repository';
import { JobPosition } from '../../../../src/resources/job-position/entities/job-position.entity';

describe('JobPositionRepository.findAllForCompany', () => {
    function build () {
        const find = jest.fn().mockResolvedValue([]);
        return { find, repository: new JobPositionRepository({ find } as unknown as Repository<JobPosition>) };
    }

    it('filters by the company id', async () => {
        const { find, repository } = build();
        await repository.findAllForCompany(4);
        expect(find).toHaveBeenCalledWith({ where: { companyId: 4 } });
    });

    it('returns every row for "all"', async () => {
        const { find, repository } = build();
        await repository.findAllForCompany('all');
        expect(find).toHaveBeenCalledWith();
    });

    it('returns [] without querying for a null company', async () => {
        const { find, repository } = build();
        await expect(repository.findAllForCompany(null)).resolves.toEqual([]);
        expect(find).not.toHaveBeenCalled();
    });
});
