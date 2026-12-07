import { Field, Float, ID, ObjectType } from '@nestjs/graphql';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { NumericTransformer } from '../../../common/transformers/numeric.transformer';
import { BankTransaction } from './bank-transaction.entity';
import { TaxTag, TaxTagSource } from './tax-tag.enum';

// Allocation of a bank movement to tax tags. A table instead of one column
// because a single PILA payment mixes health and pension; by default a rule
// tags the full amount with one allocation. Allocations of a movement always
// add up to its amount.
@ObjectType()
@Entity('bank_transaction_tax_tags')
@Index('idx_bank_transaction_tax_tags_transaction', ['transactionId'])
@Check('bank_transaction_tax_tags_amount_check', '"amount" > 0')
export class BankTransactionTaxTag {
  @Field(() => ID)
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_bank_transaction_tax_tags',
  })
  id: string;

  @ManyToOne(() => BankTransaction, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'transaction_id',
    foreignKeyConstraintName: 'FK_bank_transaction_tax_tags_transaction',
  })
  transaction: BankTransaction;

  @Field(() => ID)
  @Column({ name: 'transaction_id', type: 'uuid' })
  transactionId: string;

  @Field(() => TaxTag)
  @Column({
    name: 'tax_tag',
    type: 'enum',
    enum: TaxTag,
    enumName: 'tax_tag',
  })
  taxTag: TaxTag;

  @Field(() => Float)
  @Column({
    type: 'numeric',
    precision: 14,
    scale: 2,
    transformer: new NumericTransformer(),
  })
  amount: number;

  @Field(() => TaxTagSource)
  @Column({
    type: 'enum',
    enum: TaxTagSource,
    enumName: 'tax_tag_source',
  })
  source: TaxTagSource;

  @Field()
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
