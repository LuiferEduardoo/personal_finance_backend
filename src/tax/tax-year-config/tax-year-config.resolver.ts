import { UseGuards } from '@nestjs/common';
import { Args, Int, Query, Resolver } from '@nestjs/graphql';
import { Scopes } from '../../auth/decorators/scopes.decorator';
import { GqlAuthGuard } from '../../auth/guards/gql-auth.guard';
import { ApiScope } from '../../common/enums/api-scope.enum';
import { TaxYearConfig } from './entities/tax-year-config.entity';
import { TaxYearConfigService } from './tax-year-config.service';

// Read-only on purpose: the config is global and the UVT comes from env.
@Resolver(() => TaxYearConfig)
@UseGuards(GqlAuthGuard)
export class TaxYearConfigResolver {
  constructor(private readonly taxYearConfigService: TaxYearConfigService) {}

  @Query(() => TaxYearConfig, {
    nullable: true,
    description: 'Tax parameters of a fiscal year (null if not configured)',
  })
  @Scopes(ApiScope.TAX_READ)
  taxYearConfig(
    @Args('year', { type: () => Int }) year: number,
  ): Promise<TaxYearConfig | null> {
    return this.taxYearConfigService.findOne(year);
  }
}
