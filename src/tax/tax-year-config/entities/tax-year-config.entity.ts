import { Field, Float, Int, ObjectType } from '@nestjs/graphql';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { NumericTransformer } from '../../../common/transformers/numeric.transformer';

// Tax parameters of one Colombian fiscal year. GLOBAL (no user_id): the law
// is the same for everyone. The UVT is never hardcoded: it starts as NULL and
// is filled from the env var TAX_UVT_<YEAR> on startup (see
// TaxYearConfigService), so it cannot be edited through GraphQL.
@ObjectType({ description: 'Tax parameters of a fiscal year' })
@Entity('tax_year_config')
@Check('tax_year_config_uvt_check', '"uvt" IS NULL OR "uvt" > 0')
export class TaxYearConfig {
  @Field(() => Int)
  @PrimaryColumn({
    name: 'fiscal_year',
    type: 'smallint',
    primaryKeyConstraintName: 'PK_tax_year_config',
  })
  fiscalYear: number;

  @Field(() => Float, {
    nullable: true,
    description: 'UVT value in COP; null until TAX_UVT_<YEAR> is configured',
  })
  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    nullable: true,
    transformer: new NumericTransformer(),
  })
  uvt: number | null;

  @Field(() => Float, {
    description: 'Gross income/consumption threshold that forces filing (UVT)',
  })
  @Column({
    name: 'declaration_threshold_uvt',
    type: 'numeric',
    precision: 12,
    scale: 2,
    default: 1400,
    transformer: new NumericTransformer(),
  })
  declarationThresholdUvt: number;

  @Field(() => Float, {
    description: 'Gross patrimony threshold that forces filing (UVT)',
  })
  @Column({
    name: 'patrimony_threshold_uvt',
    type: 'numeric',
    precision: 12,
    scale: 2,
    default: 4500,
    transformer: new NumericTransformer(),
  })
  patrimonyThresholdUvt: number;

  @Field(() => Float, {
    description: 'Deduction rate over eligible electronic invoices (0.01 = 1%)',
  })
  @Column({
    name: 'invoice_deduction_rate',
    type: 'numeric',
    precision: 6,
    scale: 4,
    default: 0.01,
    transformer: new NumericTransformer(),
  })
  invoiceDeductionRate: number;

  @Field(() => Float, {
    description: 'Cap of the electronic invoice deduction (UVT)',
  })
  @Column({
    name: 'invoice_deduction_cap_uvt',
    type: 'numeric',
    precision: 12,
    scale: 2,
    default: 240,
    transformer: new NumericTransformer(),
  })
  invoiceDeductionCapUvt: number;

  @Field(() => Float, {
    description: 'Deductible share of the GMF (4x1000) paid (0.5 = 50%)',
  })
  @Column({
    name: 'gmf_deductible_rate',
    type: 'numeric',
    precision: 6,
    scale: 4,
    default: 0.5,
    transformer: new NumericTransformer(),
  })
  gmfDeductibleRate: number;

  @Field(() => [Int], {
    description: 'Threshold usage percentages that trigger alerts',
  })
  @Column({
    name: 'alert_levels',
    type: 'int',
    array: true,
    default: () => "'{70,90}'",
  })
  alertLevels: number[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @Field({ description: 'True while the UVT of this year is not configured' })
  get uvtMissing(): boolean {
    return this.uvt === null || this.uvt === undefined;
  }
}
