import { Field, ID, InputType, Int } from '@nestjs/graphql';

@InputType()
export class BankStatementsFilterInput {
  @Field(() => Int, {
    nullable: true,
    description: 'Statements whose period overlaps this year',
  })
  fiscalYear?: number;

  @Field(() => ID, { nullable: true })
  accountId?: string;

  @Field(() => Int, {
    nullable: true,
    defaultValue: 50,
    description: 'Max 200',
  })
  limit?: number;
}
