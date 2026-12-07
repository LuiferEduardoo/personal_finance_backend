import { Field, InputType, Int } from '@nestjs/graphql';
import { TaxTag } from '../entities/tax-tag.enum';

@InputType()
export class CreateTaxTagRuleInput {
  @Field({ description: 'Whole words, case and accents ignored' })
  keyword: string;

  @Field(() => TaxTag)
  taxTag: TaxTag;

  @Field(() => Int, {
    nullable: true,
    defaultValue: 0,
    description: 'Higher wins',
  })
  priority?: number;
}

@InputType()
export class UpdateTaxTagRuleInput {
  @Field({ nullable: true })
  keyword?: string;

  @Field(() => TaxTag, { nullable: true })
  taxTag?: TaxTag;

  @Field(() => Int, { nullable: true })
  priority?: number;
}
