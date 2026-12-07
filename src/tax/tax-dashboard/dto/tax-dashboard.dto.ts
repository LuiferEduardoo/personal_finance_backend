import {
  Field,
  Float,
  Int,
  ObjectType,
  registerEnumType,
} from '@nestjs/graphql';
import { TaxTag } from '../../bank-statements/entities/tax-tag.enum';
import { ThresholdLevel } from '../tax-dashboard.calculator';

registerEnumType(ThresholdLevel, {
  name: 'TaxThresholdLevel',
  description:
    'Usage of a threshold: NEAR and CRITICAL come from tax_year_config.alert_levels (70/90 by default), EXCEEDED is 100 %',
});

@ObjectType({ description: 'A metric measured against its filing threshold' })
export class TaxThresholdIndicator {
  @Field()
  metric: string;

  @Field(() => Float, { description: 'Amount in COP' })
  amount: number;

  @Field(() => Float, { nullable: true, description: 'null without UVT' })
  amountUvt: number | null;

  @Field(() => Float)
  thresholdUvt: number;

  @Field(() => Float, { nullable: true, description: 'null without UVT' })
  thresholdAmount: number | null;

  @Field(() => Float, {
    nullable: true,
    description: 'Usage of the threshold (100 = reached); null without UVT',
  })
  percent: number | null;

  @Field(() => ThresholdLevel, { nullable: true })
  level: ThresholdLevel | null;
}

@ObjectType({ description: '1% deduction for electronic invoices' })
export class TaxInvoiceDeduction {
  @Field(() => Int)
  eligibleInvoices: number;

  @Field(() => Float, { description: 'Σ total of the eligible invoices' })
  eligibleTotal: number;

  @Field(() => Float)
  rate: number;

  @Field(() => Float, { description: 'eligibleTotal * rate, before the cap' })
  uncappedAmount: number;

  @Field(() => Float)
  capUvt: number;

  @Field(() => Float, { nullable: true, description: 'null without UVT' })
  capAmount: number | null;

  @Field(() => Float, {
    description: 'Deduction after the cap (uncapped while the UVT is missing)',
  })
  amount: number;

  @Field(() => Float, { nullable: true })
  amountUvt: number | null;

  @Field(() => Float, {
    nullable: true,
    description: 'Usage of the cap (uncapped / cap)',
  })
  percent: number | null;

  @Field(() => ThresholdLevel, { nullable: true })
  level: ThresholdLevel | null;
}

@ObjectType({ description: 'Σ of the bank movement allocations of a tag' })
export class TaxTagTotal {
  @Field(() => TaxTag)
  taxTag: TaxTag;

  @Field(() => Float)
  amount: number;

  @Field(() => Float, { nullable: true })
  amountUvt: number | null;

  @Field(() => Float, {
    nullable: true,
    description:
      'Deductible part (GMF: gmf_deductible_rate); null for income or withholding tags',
  })
  deductibleAmount: number | null;

  @Field(() => Float, { nullable: true })
  deductibleAmountUvt: number | null;
}

@ObjectType({ description: 'Filing thresholds and deductions of a year' })
export class TaxDashboard {
  @Field(() => Int)
  fiscalYear: number;

  @Field(() => Float, { nullable: true })
  uvt: number | null;

  @Field({ description: 'True while TAX_UVT_<YEAR> is not configured' })
  uvtMissing: boolean;

  @Field(() => TaxThresholdIndicator, {
    description:
      'Credits on non-credit-card bank accounts (what the bank reports), internal transfers included',
  })
  consignaciones: TaxThresholdIndicator;

  @Field(() => Float, {
    description: 'Consignaciones without confirmed internal transfers',
  })
  consignacionesReal: number;

  @Field(() => Float, { description: 'Confirmed internal transfers' })
  consignacionesInternalTransfers: number;

  @Field(() => TaxThresholdIndicator, {
    description: 'Debits on credit card statements',
  })
  creditCardConsumption: TaxThresholdIndicator;

  @Field(() => TaxThresholdIndicator, {
    description:
      'Expenses ledger of the year (amount * exchange rate, without loan payments)',
  })
  purchases: TaxThresholdIndicator;

  @Field(() => Float, {
    description:
      'Secondary figure: bank debits of the year without confirmed internal transfers',
  })
  purchasesBankBased: number;

  @Field(() => TaxThresholdIndicator, {
    description: 'Consignaciones minus confirmed internal transfers',
  })
  grossIncome: TaxThresholdIndicator;

  @Field(() => TaxInvoiceDeduction)
  invoiceDeduction: TaxInvoiceDeduction;

  @Field(() => [TaxTagTotal])
  taxTags: TaxTagTotal[];

  @Field(() => Float, { description: 'Σ deductible amounts of the tags' })
  totalDeductions: number;

  @Field(() => Float, { nullable: true })
  totalDeductionsUvt: number | null;
}
