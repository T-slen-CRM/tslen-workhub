import { BaseAbstractRepository } from '../../common/repositories/base/base.abstract.repository';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JobPosition } from './entities/job-position.entity';

export class JobPositionRepository extends BaseAbstractRepository<JobPosition>{
    constructor (
    @InjectRepository(JobPosition)
    private readonly jobRepository: Repository<JobPosition>
    ) {
        super(jobRepository);
    }

    /** 'all' is the superadmin view; a null company sees nothing (TypeORM drops a null where-value). */
    async findAllForCompany (companyId: number | null | 'all'): Promise<JobPosition[]> {
        if (companyId === 'all') {
            return this.jobRepository.find();
        }
        if (companyId === null) {
            return [];
        }
        return this.jobRepository.find({ where: { companyId } });
    }
}
