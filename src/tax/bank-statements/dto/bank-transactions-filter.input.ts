import { Field, ID, InputType, Int } from '@nestjs/graphql';
import {
  BankSuggestionStatus,
  BankTransactionType,
} from '../entities/bank-transaction.entity';
import { TaxTag } from '../entities/tax-tag.enum';

@InputType()
export class BankTransactionsFilterInput {
  @Field(() => Int, {
    nullable: true,
    description: 'Calendar year of the movement date',
  })
  fiscalYear?: number;

  @Field(() => Int, {
    nullable: true,
    description: 'Month 1-12; requires fiscalYear',
  })
  month?: number;

  @Field(() => ID, { nullable: true })
  accountId?: string;

  @Field(() => ID, { nullable: true })
  statementId?: string;

  @Field(() => BankTransactionType, { nullable: true })
  type?: BankTransactionType;

  @Field(() => TaxTag, {
    nullable: true,
    description: 'Movements with an allocation to this tag',
  })
  taxTag?: TaxTag;

  @Field({ nullable: true, description: 'true = movements without any tag' })
  untagged?: boolean;

  @Field(() => BankSuggestionStatus, { nullable: true })
  internalTransferStatus?: BankSuggestionStatus;

  @Field(() => BankSuggestionStatus, { nullable: true })
  invoiceLinkStatus?: BankSuggestionStatus;

  @Field(() => Int, {
    nullable: true,
    defaultValue: 50,
    description: 'Max 200',
  })
  limit?: number;

  @Field(() => Int, { nullable: true, defaultValue: 0 })
  offset?: number;
}
