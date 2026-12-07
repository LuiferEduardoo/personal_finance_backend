import { UseGuards } from '@nestjs/common';
import {
  Args,
  ID,
  Int,
  Mutation,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { JwtPayload } from '../../auth/auth.service';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Scopes } from '../../auth/decorators/scopes.decorator';
import { GqlAuthGuard } from '../../auth/guards/gql-auth.guard';
import { ApiScope } from '../../common/enums/api-scope.enum';
import { BankTransactionsService } from './bank-transactions.service';
import { BankTransactionsFilterInput } from './dto/bank-transactions-filter.input';
import { TaxTagAllocationInput } from './dto/tax-tag-allocation.input';
import { BankTransactionTaxTag } from './entities/bank-transaction-tax-tag.entity';
import { BankTransaction } from './entities/bank-transaction.entity';

// tags preloaded for a whole page (avoids one query per movement)
type WithTags = BankTransaction & {
  preloadedTaxTags?: BankTransactionTaxTag[];
};

@Resolver(() => BankTransaction)
@UseGuards(GqlAuthGuard)
export class BankTransactionsResolver {
  constructor(private readonly transactionsService: BankTransactionsService) {}

  @Query(() => [BankTransaction], {
    description:
      'Movements reported by the bank statements (fiscal mirror; never affects account balances)',
  })
  @Scopes(ApiScope.TAX_READ)
  async bankTransactions(
    @CurrentUser() user: JwtPayload,
    @Args('filter', { nullable: true }) filter?: BankTransactionsFilterInput,
  ): Promise<BankTransaction[]> {
    const transactions = await this.transactionsService.findAll(
      user.sub,
      filter,
    );
    const tags = await this.transactionsService.tagsFor(
      transactions.map((tx) => tx.id),
    );
    for (const tx of transactions as WithTags[]) {
      tx.preloadedTaxTags = tags.get(tx.id) ?? [];
    }
    return transactions;
  }

  @Mutation(() => BankTransaction, {
    description:
      'Replaces the tags of a movement with manual allocations that must add up to its amount; an empty list clears them',
  })
  @Scopes(ApiScope.TAX_WRITE)
  setBankTransactionTaxTags(
    @CurrentUser() user: JwtPayload,
    @Args('transactionId', { type: () => ID }) transactionId: string,
    @Args('allocations', { type: () => [TaxTagAllocationInput] })
    allocations: TaxTagAllocationInput[],
  ): Promise<BankTransaction> {
    return this.transactionsService.setTaxTags(
      user.sub,
      transactionId,
      allocations,
    );
  }

  @Mutation(() => BankTransaction, {
    description: 'Confirms the suggested internal transfer (both movements)',
  })
  @Scopes(ApiScope.TAX_WRITE)
  confirmInternalTransfer(
    @CurrentUser() user: JwtPayload,
    @Args('transactionId', { type: () => ID }) transactionId: string,
  ): Promise<BankTransaction> {
    return this.transactionsService.confirmInternalTransfer(
      user.sub,
      transactionId,
    );
  }

  @Mutation(() => BankTransaction, {
    description:
      'Rejects (or undoes) the internal transfer pairing of both movements; it is not suggested again',
  })
  @Scopes(ApiScope.TAX_WRITE)
  rejectInternalTransfer(
    @CurrentUser() user: JwtPayload,
    @Args('transactionId', { type: () => ID }) transactionId: string,
  ): Promise<BankTransaction> {
    return this.transactionsService.rejectInternalTransfer(
      user.sub,
      transactionId,
    );
  }

  @Mutation(() => BankTransaction, {
    description:
      'Confirms the suggested invoice link: the invoice becomes electronically paid (paymentSource = BANK_MATCH)',
  })
  @Scopes(ApiScope.TAX_WRITE)
  confirmInvoiceLink(
    @CurrentUser() user: JwtPayload,
    @Args('transactionId', { type: () => ID }) transactionId: string,
  ): Promise<BankTransaction> {
    return this.transactionsService.confirmInvoiceLink(user.sub, transactionId);
  }

  @Mutation(() => BankTransaction, {
    description: 'Rejects a suggested invoice link',
  })
  @Scopes(ApiScope.TAX_WRITE)
  rejectInvoiceLink(
    @CurrentUser() user: JwtPayload,
    @Args('transactionId', { type: () => ID }) transactionId: string,
  ): Promise<BankTransaction> {
    return this.transactionsService.rejectInvoiceLink(user.sub, transactionId);
  }

  @Mutation(() => Int, {
    description:
      'Re-runs the keyword rules over the fiscal year (manual tags are kept); returns the movements tagged by a rule',
  })
  @Scopes(ApiScope.TAX_WRITE)
  reapplyTaxTagRules(
    @CurrentUser() user: JwtPayload,
    @Args('fiscalYear', { type: () => Int }) fiscalYear: number,
  ): Promise<number> {
    return this.transactionsService.reapplyTaxTagRules(user.sub, fiscalYear);
  }

  @ResolveField(() => [BankTransactionTaxTag])
  async taxTags(@Parent() tx: WithTags): Promise<BankTransactionTaxTag[]> {
    if (tx.preloadedTaxTags) {
      return tx.preloadedTaxTags;
    }
    const tags = await this.transactionsService.tagsFor([tx.id]);
    return tags.get(tx.id) ?? [];
  }
}
