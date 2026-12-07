import {
  Field,
  Float,
  ID,
  ObjectType,
  registerEnumType,
} from '@nestjs/graphql';
import {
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
import { MailConnection } from '../../../mail/entities/mail-connection.entity';
import { Expense } from '../../../transactions/entities/expense.entity';
import { User } from '../../../users/entities/user.entity';
import { BankTransaction } from '../../bank-statements/entities/bank-transaction.entity';
import { isEligibleFor1Percent } from '../eligibility';

export enum PaymentSource {
  // derived from the invoice PaymentMeansCode
  INVOICE = 'invoice',
  // set by the user
  MANUAL = 'manual',
  // confirmed against a bank statement movement
  BANK_MATCH = 'bank_match',
}

export enum TaxClassification {
  PERSONAL_1_PERCENT = 'personal_1_percent',
  BUSINESS_DEDUCTIBLE = 'business_deductible',
  NON_DEDUCTIBLE = 'non_deductible',
}

registerEnumType(PaymentSource, {
  name: 'ElectronicInvoicePaymentSource',
  description: 'Where isElectronicPayment comes from',
});
registerEnumType(TaxClassification, {
  name: 'TaxClassification',
  description: 'How an electronic invoice counts in the income tax return',
});

// Fiscal mirror of a DIAN electronic invoice (feature "1% deduction").
//
// Independent from expenses: the fiscal Gmail scan stores invoices of ANY
// sender without creating an expense, while configured senders also create
// their expense and fill expense_id. Both converge on (user_id, cufe), so
// whichever arrives first inserts the row and the other only links it.
@ObjectType()
@Entity('electronic_invoices')
@Unique('electronic_invoices_cufe_unique', ['userId', 'cufe'])
@Index('idx_electronic_invoices_user_date', ['userId', 'issueDate'])
export class ElectronicInvoice {
  @Field(() => ID)
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_electronic_invoices',
  })
  id: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'FK_electronic_invoices_user',
  })
  user: User;

  @Field(() => ID)
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Field()
  @Column({ type: 'text' })
  cufe: string;

  @Field()
  @Column({ name: 'invoice_number', type: 'text' })
  invoiceNumber: string;

  @Field()
  @Column({ name: 'issue_date', type: 'date' })
  issueDate: string;

  @Field(() => String, { nullable: true })
  @Column({ name: 'issuer_nit', type: 'text', nullable: true })
  issuerNit: string | null;

  @Field()
  @Column({ name: 'issuer_name', type: 'text' })
  issuerName: string;

  @Field(() => Float, {
    nullable: true,
    description: 'Sum of the lines before taxes (LineExtensionAmount)',
  })
  @Column({
    type: 'numeric',
    precision: 14,
    scale: 2,
    nullable: true,
    transformer: new NumericTransformer(),
  })
  subtotal: number | null;

  @Field(() => Float, { description: 'IVA of the invoice (tax scheme 01)' })
  @Column({
    name: 'tax_iva',
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: 0,
    transformer: new NumericTransformer(),
  })
  taxIva: number;

  @Field(() => Float, { description: 'Amount paid (PayableAmount)' })
  @Column({
    name: 'total_amount',
    type: 'numeric',
    precision: 14,
    scale: 2,
    transformer: new NumericTransformer(),
  })
  totalAmount: number;

  @Field()
  @Column({ type: 'char', length: 3 })
  currency: string;

  @Field(() => String, {
    nullable: true,
    description: 'DIAN PaymentMeansCode (10 = cash, 48 = credit card, ...)',
  })
  @Column({ name: 'payment_means_code', type: 'text', nullable: true })
  paymentMeansCode: string | null;

  @Field(() => Boolean, {
    nullable: true,
    description: 'Paid through an electronic means; null = unknown',
  })
  @Column({ name: 'is_electronic_payment', type: 'boolean', nullable: true })
  isElectronicPayment: boolean | null;

  @Field(() => PaymentSource)
  @Column({
    name: 'payment_source',
    type: 'enum',
    enum: PaymentSource,
    enumName: 'electronic_invoice_payment_source',
    default: PaymentSource.INVOICE,
  })
  paymentSource: PaymentSource;

  @Field(() => TaxClassification)
  @Column({
    name: 'tax_classification',
    type: 'enum',
    enum: TaxClassification,
    enumName: 'electronic_invoice_tax_classification',
    default: TaxClassification.PERSONAL_1_PERCENT,
  })
  taxClassification: TaxClassification;

  @Field(() => String, {
    nullable: true,
    description: 'Gmail message id the invoice was read from',
  })
  @Column({ name: 'source_email_id', type: 'text', nullable: true })
  sourceEmailId: string | null;

  @ManyToOne(() => MailConnection, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'mail_connection_id',
    foreignKeyConstraintName: 'FK_electronic_invoices_mail_connection',
  })
  mailConnection: MailConnection | null;

  @Field(() => ID, { nullable: true })
  @Column({ name: 'mail_connection_id', type: 'uuid', nullable: true })
  mailConnectionId: string | null;

  @ManyToOne(() => Expense, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'expense_id',
    foreignKeyConstraintName: 'FK_electronic_invoices_expense',
  })
  expense: Expense | null;

  @Field(() => ID, { nullable: true })
  @Column({ name: 'expense_id', type: 'uuid', nullable: true })
  expenseId: string | null;

  @ManyToOne(() => BankTransaction, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'linked_bank_transaction_id',
    foreignKeyConstraintName: 'FK_electronic_invoices_bank_transaction',
  })
  linkedBankTransaction: BankTransaction | null;

  // set when a bank statement match is confirmed (confirmInvoiceLink)
  @Field(() => ID, { nullable: true })
  @Column({
    name: 'linked_bank_transaction_id',
    type: 'uuid',
    nullable: true,
  })
  linkedBankTransactionId: string | null;

  @Field()
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Field()
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @Field({
    description:
      'Counts for the 1% deduction: paid electronically and classified as personal',
  })
  get eligibleFor1Percent(): boolean {
    return isEligibleFor1Percent(this);
  }
}
