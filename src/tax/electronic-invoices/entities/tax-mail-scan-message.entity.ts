import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { MailConnection } from '../../../mail/entities/mail-connection.entity';

export enum TaxMailScanStatus {
  PROCESSING = 'processing',
  // at least one invoice of the message was stored
  RECORDED = 'recorded',
  // every invoice of the message was already stored
  DUPLICATE = 'duplicate',
  NO_INVOICE = 'no_invoice',
  // invoices issued before the first configured fiscal year
  OUT_OF_RANGE = 'out_of_range',
  FAILED = 'failed',
}

// Idempotency lock of the fiscal Gmail scan, same idea as mail_messages but
// separate: the fiscal scan reads every sender and never creates expenses, so
// it must not claim the messages the expense flow processes. Only whoever
// inserts (or reclaims a failed/stale) row processes the message.
@Entity('tax_mail_scan_messages')
@Unique('tax_mail_scan_messages_gmail_unique', [
  'connectionId',
  'gmailMessageId',
])
export class TaxMailScanMessage {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_tax_mail_scan_messages',
  })
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => MailConnection, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'connection_id',
    foreignKeyConstraintName: 'FK_tax_mail_scan_messages_connection',
  })
  connection: MailConnection;

  @Column({ name: 'connection_id', type: 'uuid' })
  connectionId: string;

  @Column({ name: 'gmail_message_id', type: 'text' })
  gmailMessageId: string;

  @Column({
    type: 'enum',
    enum: TaxMailScanStatus,
    enumName: 'tax_mail_scan_status',
    default: TaxMailScanStatus.PROCESSING,
  })
  status: TaxMailScanStatus;

  @Column({ type: 'text', nullable: true })
  error: string | null;

  @Column({ name: 'invoices_recorded', type: 'int', default: 0 })
  invoicesRecorded: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
