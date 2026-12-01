import { Controller, Post, Body, Patch, Param, ParseIntPipe } from '@nestjs/common';
import { CompanyService } from './company.service';
import { CreateCompanyDto } from './dto/create-company.dto';
import { Company } from './entities/company.entity';
import { SkipAuth } from '../auth/decorators/public.guard';
import { Access } from '../../common/access/access.decorators';
import { UpdateCompanyDto } from './dto/update-company.dto';
import { SetAgentAccessDto } from './dto/set-agent-access.dto';

@Controller('company')
export class CompanyController {
    constructor (private readonly companyService: CompanyService) {}
  @SkipAuth()
  @Post()
    create (@Body() createCompanyDto: CreateCompanyDto): Promise<Company> {
        return this.companyService.create(createCompanyDto);
    }
  @Patch(':id')
  @Access('company', 'write')
  update (
      @Param('id', ParseIntPipe) id: number,
      @Body() updateCompanyDto: UpdateCompanyDto
  ): Promise<Company> {
      return this.companyService.update(id, updateCompanyDto);
  }

  // Its own route, so the company rules page's full-company save can't
  // flip it back with a stale value (sanitizeCompanyUpdate drops it).
  @Patch(':id/agent-access')
  @Access('company', 'write')
  setAgentAccess (
      @Param('id', ParseIntPipe) id: number,
      @Body() dto: SetAgentAccessDto
  ): Promise<{ agentAccess: boolean }> {
      return this.companyService.setAgentAccess(id, dto.enabled);
  }
}
