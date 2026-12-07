import { Field, InputType, Int } from '@nestjs/graphql';
import { TaxClassification } from '../entities/electronic-invoice.entity';

@InputType()
export class ElectronicInvoicesFilterInput {
  @Field(() => Int, {
    nullable: true,
    description: 'Calendar year of the issue date',
  })
  fiscalYear?: number;

  @Field(() => Int, {
    nullable: true,
    description: 'Month 1-12 of the issue date; requires fiscalYear',
  })
  month?: number;

  @Field({ nullable: true })
  issuerNit?: string;

  @Field({ nullable: true })
  eligibleFor1Percent?: boolean;

  @Field(() => TaxClassification, { nullable: true })
  classification?: TaxClassification;

  @Field(() => Int, {
    nullable: true,
    defaultValue: 50,
    description: 'Max 200',
  })
  limit?: number;

  @Field(() => Int, { nullable: true, defaultValue: 0 })
  offset?: number;
}
