import { UseGuards } from '@nestjs/common';
import { Args, Query, Resolver } from '@nestjs/graphql';
import { JwtPayload } from '../../auth/auth.service';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Scopes } from '../../auth/decorators/scopes.decorator';
import { GqlAuthGuard } from '../../auth/guards/gql-auth.guard';
import { ApiScope } from '../../common/enums/api-scope.enum';
import { BankStatementsImportService } from './bank-statements-import.service';
import { BankStatementsFilterInput } from './dto/bank-statements-filter.input';
import { BankStatement } from './entities/bank-statement.entity';

// Upload/review/commit go through REST (/tax/bank-statements); GraphQL only
// lists them.
@Resolver(() => BankStatement)
@UseGuards(GqlAuthGuard)
export class BankStatementsResolver {
  constructor(private readonly importService: BankStatementsImportService) {}

  @Query(() => [BankStatement])
  @Scopes(ApiScope.TAX_READ)
  bankStatements(
    @CurrentUser() user: JwtPayload,
    @Args('filter', { nullable: true }) filter?: BankStatementsFilterInput,
  ): Promise<BankStatement[]> {
    return this.importService.findStatements(
      user.sub,
      filter ?? {},
      filter?.limit ?? 50,
    );
  }
}
