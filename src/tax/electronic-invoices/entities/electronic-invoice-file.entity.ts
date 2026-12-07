import { registerEnumType } from '@nestjs/graphql';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ElectronicInvoice } from './electronic-invoice.entity';

export enum ElectronicInvoiceFileKind {
  XML = 'xml',
  PDF = 'pdf',
}

registerEnumType(ElectronicInvoiceFileKind, {
  name: 'ElectronicInvoiceFileKind',
});

// Support files of an electronic invoice (legal XML + graphic PDF), stored as
// bytea like import_batches.file_data: there is no storage service, and the
// extractor already caps every file at 15 MB. Not exposed through GraphQL;
// downloaded through REST.
@Entity('electronic_invoice_files')
@Index('idx_electronic_invoice_files_invoice', ['invoiceId'])
export class ElectronicInvoiceFile {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_electronic_invoice_files',
  })
  id: string;

  @ManyToOne(() => ElectronicInvoice, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'invoice_id',
    foreignKeyConstraintName: 'FK_electronic_invoice_files_invoice',
  })
  invoice: ElectronicInvoice;

  @Column({ name: 'invoice_id', type: 'uuid' })
  invoiceId: string;

  @Column({
    type: 'enum',
    enum: ElectronicInvoiceFileKind,
    enumName: 'electronic_invoice_file_kind',
  })
  kind: ElectronicInvoiceFileKind;

  @Column({ type: 'text' })
  filename: string;

  @Column({ name: 'mime_type', type: 'text' })
  mimeType: string;

  @Column({ name: 'size_bytes', type: 'int' })
  sizeBytes: number;

  @Column({ type: 'bytea' })
  data: Buffer;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
