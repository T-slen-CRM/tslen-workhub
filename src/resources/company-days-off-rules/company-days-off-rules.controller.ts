import { Body, Controller, Get, Param, ParseIntPipe, Patch } from '@nestjs/common';
import { CompanyDaysOffRulesService } from './company-days-off-rules.service';
import { User } from '../users/decorators/user.decorator';
import { Users } from '../users/entities/users.entity';
import { CompanyDaysOffRules } from './entities/company-days-off-rules.entity';
import { Access, AuthOnly } from '../../common/access/access.decorators';
import { UpdateCompanyDaysOffRuleDto } from './dto/update-company-days-off-rule.dto';
@Controller('company-days-off-rules')
export class CompanyDaysOffRulesController {
    constructor (private companyDaysOffRulesService: CompanyDaysOffRulesService) {}
  @Get()
  @AuthOnly() // scoped to the caller's own company; there is no id to authorise
    async findOneById (@User() user: Users): Promise<CompanyDaysOffRules> {
        return await this.companyDaysOffRulesService.findOneById(user.companyId, user);
    }
  @Patch(':id')
  @Access('companyDaysOffRules', 'write')
  async update (
    @Param('id', ParseIntPipe) id: number,
    @Body() updateCompanyDaysOffRuleDto: UpdateCompanyDaysOffRuleDto): Promise<CompanyDaysOffRules> {
      return await this.companyDaysOffRulesService.update(id, updateCompanyDaysOffRuleDto);
  }

}
