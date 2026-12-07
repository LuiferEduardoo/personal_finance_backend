import { UseGuards } from '@nestjs/common';
import { Args, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import { JwtPayload } from '../../auth/auth.service';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Scopes } from '../../auth/decorators/scopes.decorator';
import { GqlAuthGuard } from '../../auth/guards/gql-auth.guard';
import { ApiScope } from '../../common/enums/api-scope.enum';
import {
  CreateTaxTagRuleInput,
  UpdateTaxTagRuleInput,
} from './dto/tax-tag-rule.input';
import { TaxTagRule } from './entities/tax-tag-rule.entity';
import { TaxTagRulesService } from './tax-tag-rules.service';

@Resolver(() => TaxTagRule)
@UseGuards(GqlAuthGuard)
export class TaxTagRulesResolver {
  constructor(private readonly rulesService: TaxTagRulesService) {}

  @Query(() => [TaxTagRule], {
    description: 'Own keyword rules plus the read-only global defaults',
  })
  @Scopes(ApiScope.TAX_READ)
  taxTagRules(@CurrentUser() user: JwtPayload): Promise<TaxTagRule[]> {
    return this.rulesService.findAll(user.sub);
  }

  @Mutation(() => TaxTagRule)
  @Scopes(ApiScope.TAX_WRITE)
  createTaxTagRule(
    @CurrentUser() user: JwtPayload,
    @Args('input') input: CreateTaxTagRuleInput,
  ): Promise<TaxTagRule> {
    return this.rulesService.create(user.sub, input);
  }

  @Mutation(() => TaxTagRule, { description: 'Only own rules' })
  @Scopes(ApiScope.TAX_WRITE)
  updateTaxTagRule(
    @CurrentUser() user: JwtPayload,
    @Args('id', { type: () => ID }) id: string,
    @Args('input') input: UpdateTaxTagRuleInput,
  ): Promise<TaxTagRule> {
    return this.rulesService.update(user.sub, id, input);
  }

  @Mutation(() => Boolean, { description: 'Only own rules' })
  @Scopes(ApiScope.TAX_WRITE)
  removeTaxTagRule(
    @CurrentUser() user: JwtPayload,
    @Args('id', { type: () => ID }) id: string,
  ): Promise<boolean> {
    return this.rulesService.remove(user.sub, id);
  }
}
