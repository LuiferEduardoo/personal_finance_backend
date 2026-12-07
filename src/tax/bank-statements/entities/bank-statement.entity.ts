import { Field, ID, Int, ObjectType, registerEnumType } from '@nestjs/graphql';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { PaymentMethod } from '../../../payment-methods/entities/payment-method.entity';
import { User } from '../../../users/entities/user.entity';

export enum BankProductType {
  CHECKING = 'checking',
  SAVINGS = 'savings',
  CREDIT_CARD = 'credit_card',
  WALLET = 'wallet',
}

export enum BankStatementSource {
  CSV = 'csv',
  XLSX = 'xlsx',
  PDF = 'pdf',
}

export enum BankStatementStatus {
  PARSED = 'parsed',
  COMMITTED = 'committed',
  DISCARDED = 'discarded',
}

registerEnumType(BankProductType, { name: 'BankProductType' });
registerEnumType(BankStatementSource, { name: 'BankStatementSource' });
registerEnumType(BankStatementStatus, { name: 'BankStatementStatus' });

@ObjectType()
export class BankStatementStats {
  @Field(() => Int)
  totalRows: number;

  @Field(() => Int)
  importable: number;

  @Field(() => Int)
  duplicates: number;

  @Field(() => Int)
  withErrors: number;

  @Field(() => Int, { nullable: true })
  inserted?: number;

  @Field(() => Int, { nullable: true })
  ruleTagged?: number;

  @Field(() => Int, { nullable: true })
  transferSuggestions?: number;

  @Field(() => Int, { nullable: true })
  invoiceSuggestions?: number;
}

// An uploaded bank statement: analyze -> review -> commit, like the
// investments import. The raw file is archived (bytea) so the column mapping
// can be corrected without uploading it again; it is dropped on commit.
@ObjectType()
@Entity('bank_statements')
@Index('idx_bank_statements_user', ['userId', 'createdAt'])
export class BankStatement {
  @Field(() => ID)
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_bank_statements',
  })
  id: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'FK_bank_statements_user',
  })
  user: User;

  @Field(() => ID)
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => PaymentMethod, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'account_id',
    foreignKeyConstraintName: 'FK_bank_statements_account',
  })
  account: PaymentMethod;

  @Field(() => ID)
  @Column({ name: 'account_id', type: 'uuid' })
  accountId: string;

  @Field(() => String, { nullable: true })
  @Column({ type: 'text', nullable: true })
  institution: string | null;

  @Field(() => BankProductType)
  @Column({
    name: 'product_type',
    type: 'enum',
    enum: BankProductType,
    enumName: 'bank_product_type',
  })
  productType: BankProductType;

  @Field(() => String, { nullable: true })
  @Column({ name: 'period_start', type: 'date', nullable: true })
  periodStart: string | null;

  @Field(() => String, { nullable: true })
  @Column({ name: 'period_end', type: 'date', nullable: true })
  periodEnd: string | null;

  @Field(() => BankStatementSource)
  @Column({
    type: 'enum',
    enum: BankStatementSource,
    enumName: 'bank_statement_source',
  })
  source: BankStatementSource;

  @Field(() => String, { nullable: true })
  @Column({ name: 'file_name', type: 'text', nullable: true })
  fileName: string | null;

  // never exposed: megabytes of binary nobody asked for
  @Column({ name: 'file_data', type: 'bytea', nullable: true })
  fileData: Buffer | null;

  @Column({ name: 'file_mime_type', type: 'text', nullable: true })
  fileMimeType: string | null;

  @Field(() => String, { nullable: true })
  @Column({ name: 'parser_profile', type: 'text', nullable: true })
  parserProfile: string | null;

  @Column({ name: 'column_mapping', type: 'jsonb', nullable: true })
  columnMapping: Record<string, string> | null;

  @Column({ type: 'jsonb', nullable: true })
  draft: unknown[] | null;

  @Field(() => BankStatementStatus)
  @Column({
    type: 'enum',
    enum: BankStatementStatus,
    enumName: 'bank_statement_status',
    default: BankStatementStatus.PARSED,
  })
  status: BankStatementStatus;

  @Field(() => BankStatementStats, { nullable: true })
  @Column({ type: 'jsonb', nullable: true })
  stats: BankStatementStats | null;

  @Field()
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Field()
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
