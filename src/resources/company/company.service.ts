import { Injectable } from '@nestjs/common';
import { BaseAbstractService } from '../../common/services/base/base.abstract.service';
import { Company } from './entities/company.entity';
import { CompanyRepository } from './company.repository';
import { ErrorService } from '../../common/services/error/error.service';

@Injectable()
export class CompanyService extends BaseAbstractService<Company> {
    constructor (
    private readonly repository: CompanyRepository,
    errorService: ErrorService,
    ) {
        super(repository, errorService);
        this.currentRepository = repository;
    }

}
