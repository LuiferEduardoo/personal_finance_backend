import {
  Field,
  Float,
  ID,
  Int,
  ObjectType,
  registerEnumType,
} from '@nestjs/graphql';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { NumericTransformer } from '../../../common/transformers/numeric.transformer';
import { PaymentMethod } from '../../../payment-methods/entities/payment-method.entity';
import { User } from '../../../users/entities/user.entity';
import { ElectronicInvoice } from '../../electronic-invoices/entities/electronic-invoice.entity';
import { BankStatement } from './bank-statement.entity';

// Always from the account holder's perspective: debit = money out or a card
// charge; credit = money in or a payment to the card.
export enum BankTransactionType {
  CREDIT = 'credit',
  DEBIT = 'debit',
}

export enum BankSuggestionStatus {
  SUGGESTED = 'suggested',
  CONFIRMED = 'confirmed',
  REJECTED = 'rejected',
}

registerEnumType(BankTransactionType, { name: 'BankTransactionType' });
registerEnumType(BankSuggestionStatus, {
  name: 'BankSuggestionStatus',
  description: 'State of an automatic pairing suggestion',
});

// Fiscal mirror of what the bank reports (close to the DIAN "exógena").
// Deliberately separate from expenses/incomes: it never touches
// payment_methods.balance nor the expense ledger.
//
// dedupe_hash = sha256(account, date, signed amount, normalized description,
// occurrence_index); identical rows of overlapping statements get the same
// occurrence index, so re-importing a period is free.
@ObjectType()
@Entity('bank_transactions')
@Unique('bank_transactions_dedupe_unique', ['userId', 'dedupeHash'])
@Index('idx_bank_transactions_user_date', ['userId', 'transactionDate'])
@Index('idx_bank_transactions_account_date', ['accountId', 'transactionDate'])
@Check('bank_transactions_amount_check', '"amount" > 0')
export class BankTransaction {
  @Field(() => ID)
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_bank_transactions',
  })
  id: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'FK_bank_transactions_user',
  })
  user: User;

  @Field(() => ID)
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => PaymentMethod, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'account_id',
    foreignKeyConstraintName: 'FK_bank_transactions_account',
  })
  account: PaymentMethod;

  @Field(() => ID)
  @Column({ name: 'account_id', type: 'uuid' })
  accountId: string;

  @ManyToOne(() => BankStatement, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'statement_id',
    foreignKeyConstraintName: 'FK_bank_transactions_statement',
  })
  statement: BankStatement | null;

  @Field(() => ID, {
    nullable: true,
    description: 'Statement that first brought this movement',
  })
  @Column({ name: 'statement_id', type: 'uuid', nullable: true })
  statementId: string | null;

  @Field()
  @Column({ name: 'transaction_date', type: 'date' })
  transactionDate: string;

  @Field()
  @Column({ type: 'text' })
  description: string;

  @Field(() => Float, { description: 'Always positive; see type' })
  @Column({
    type: 'numeric',
    precision: 14,
    scale: 2,
    transformer: new NumericTransformer(),
  })
  amount: number;

  @Field(() => BankTransactionType)
  @Column({
    type: 'enum',
    enum: BankTransactionType,
    enumName: 'bank_transaction_type',
  })
  type: BankTransactionType;

  @Field(() => Float, { nullable: true })
  @Column({
    name: 'balance_after',
    type: 'numeric',
    precision: 14,
    scale: 2,
    nullable: true,
    transformer: new NumericTransformer(),
  })
  balanceAfter: number | null;

  @Field(() => Int)
  @Column({ name: 'occurrence_index', type: 'int', default: 0 })
  occurrenceIndex: number;

  @Column({ name: 'dedupe_hash', type: 'char', length: 64 })
  dedupeHash: string;

  @Field({ description: 'True only once the transfer pair is confirmed' })
  @Column({ name: 'is_internal_transfer', type: 'boolean', default: false })
  isInternalTransfer: boolean;

  @ManyToOne(() => BankTransaction, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'internal_transfer_pair_id',
    foreignKeyConstraintName: 'FK_bank_transactions_transfer_pair',
  })
  internalTransferPair: BankTransaction | null;

  @Field(() => ID, { nullable: true })
  @Column({ name: 'internal_transfer_pair_id', type: 'uuid', nullable: true })
  internalTransferPairId: string | null;

  @Field(() => BankSuggestionStatus, { nullable: true })
  @Column({
    name: 'internal_transfer_status',
    type: 'enum',
    enum: BankSuggestionStatus,
    enumName: 'bank_suggestion_status',
    nullable: true,
  })
  internalTransferStatus: BankSuggestionStatus | null;

  @ManyToOne(() => ElectronicInvoice, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'linked_invoice_id',
    foreignKeyConstraintName: 'FK_bank_transactions_invoice',
  })
  linkedInvoice: ElectronicInvoice | null;

  @Field(() => ID, { nullable: true })
  @Column({ name: 'linked_invoice_id', type: 'uuid', nullable: true })
  linkedInvoiceId: string | null;

  @Field(() => BankSuggestionStatus, { nullable: true })
  @Column({
    name: 'invoice_link_status',
    type: 'enum',
    enum: BankSuggestionStatus,
    enumName: 'bank_suggestion_status',
    nullable: true,
  })
  invoiceLinkStatus: BankSuggestionStatus | null;

  @Field()
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Field()
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
