import { UseGuards } from '@nestjs/common';
import { Args, Int, Query, Resolver } from '@nestjs/graphql';
import { JwtPayload } from '../../auth/auth.service';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Scopes } from '../../auth/decorators/scopes.decorator';
import { GqlAuthGuard } from '../../auth/guards/gql-auth.guard';
import { ApiScope } from '../../common/enums/api-scope.enum';
import { TaxDashboard } from './dto/tax-dashboard.dto';
import { TaxDashboardService } from './tax-dashboard.service';

@Resolver(() => TaxDashboard)
@UseGuards(GqlAuthGuard)
export class TaxDashboardResolver {
  constructor(private readonly dashboardService: TaxDashboardService) {}

  @Query(() => TaxDashboard, {
    description:
      'Filing thresholds (COP, UVT, % and level), 1% invoice deduction and tag deductions of a fiscal year',
  })
  @Scopes(ApiScope.TAX_READ)
  taxDashboard(
    @CurrentUser() user: JwtPayload,
    @Args('fiscalYear', { type: () => Int }) fiscalYear: number,
  ): Promise<TaxDashboard> {
    return this.dashboardService.dashboard(
      user.sub,
      fiscalYear,
    ) as Promise<TaxDashboard>;
  }
}
