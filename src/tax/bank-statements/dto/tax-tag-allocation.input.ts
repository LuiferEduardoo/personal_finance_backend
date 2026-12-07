import { Field, Float, InputType } from '@nestjs/graphql';
import { TaxTag } from '../entities/tax-tag.enum';

@InputType()
export class TaxTagAllocationInput {
  @Field(() => TaxTag)
  taxTag: TaxTag;

  @Field(() => Float, {
    description: 'Positive; all allocations add up to the movement amount',
  })
  amount: number;
}
