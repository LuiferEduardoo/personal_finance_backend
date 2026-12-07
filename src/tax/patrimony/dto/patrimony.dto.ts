import { Field, Float, ID, InputType, Int, ObjectType } from '@nestjs/graphql';
import { TaxThresholdIndicator } from '../../tax-dashboard/dto/tax-dashboard.dto';
import {
  PatrimonyItemCategory,
  PatrimonyItemKind,
} from '../entities/patrimony-item.entity';

@ObjectType({ description: 'Totals of a patrimony snapshot' })
export class PatrimonySummary {
  @Field(() => Float, { description: 'Σ effective value of the assets' })
  grossPatrimony: number;

  @Field(() => Float, { description: 'Σ effective value of the liabilities' })
  totalLiabilities: number;

  @Field(() => Float)
  netPatrimony: number;

  @Field(() => TaxThresholdIndicator, {
    description: 'Gross patrimony against patrimony_threshold_uvt',
  })
  threshold: TaxThresholdIndicator;
}

@InputType()
export class CreatePatrimonyItemInput {
  @Field(() => Int)
  fiscalYear: number;

  @Field(() => PatrimonyItemKind)
  kind: PatrimonyItemKind;

  @Field(() => PatrimonyItemCategory)
  category: PatrimonyItemCategory;

  @Field()
  description: string;

  @Field(() => Float, { description: 'Value at Dec 31 in COP (>= 0)' })
  declaredValue: number;

  @Field(() => ID, { nullable: true })
  accountId?: string | null;

  @Field(() => String, { nullable: true })
  notes?: string | null;
}

// kind, category, description and account only change on MANUAL items;
// notes on any item
@InputType()
export class UpdatePatrimonyItemInput {
  @Field(() => PatrimonyItemKind, { nullable: true })
  kind?: PatrimonyItemKind;

  @Field(() => PatrimonyItemCategory, { nullable: true })
  category?: PatrimonyItemCategory;

  @Field({ nullable: true })
  description?: string;

  @Field(() => ID, { nullable: true })
  accountId?: string | null;

  @Field(() => String, { nullable: true })
  notes?: string | null;
}
