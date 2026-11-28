import { Controller, Post, Body, Patch, Param, ParseIntPipe, ForbiddenException } from '@nestjs/common';
import { CompanyService } from './company.service';
import { CreateCompanyDto } from './dto/create-company.dto';
import { Company } from './entities/company.entity';
import { SkipAuth } from '../auth/decorators/public.guard';
import { UpdateCompanyDto } from './dto/update-company.dto';
import { Roles } from '../../common/guards/roles/roles.decorator';
import { Role } from '@tslen-workhub/shared';
import { User } from '../users/decorators/user.decorator';
import { Users } from '../users/entities/users.entity';

@Controller('company')
export class CompanyController {
    constructor (private readonly companyService: CompanyService) {}
  @SkipAuth()
  @Post()
    create (@Body() createCompanyDto: CreateCompanyDto): Promise<Company> {
        return this.companyService.create(createCompanyDto);
    }
  @Patch(':id')
  @Roles(Role.Admin, Role.Manager)
  update (
      @User() user: Users,
      @Param('id', ParseIntPipe) id: number,
      @Body() updateCompanyDto: UpdateCompanyDto
  ): Promise<Company> {
      // A manager may only edit their OWN company — the role guard alone
      // would still let a manager of company A edit company B (cross-tenant).
      // Admins are company-agnostic super-admins elsewhere (PermissionGuard
      // grants Role.Admin unconditionally), so they are not company-scoped here.
      if (user.role !== Role.Admin && user.companyId !== id) {
          throw new ForbiddenException('not allowed to edit this company');
      }
      return this.companyService.update(id, updateCompanyDto);
  }
}
