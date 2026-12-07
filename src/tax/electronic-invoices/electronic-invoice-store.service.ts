import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ParsedInvoice } from '../../mail/parsing/ubl-invoice.parser';
import {
  fiscalFloor,
  TaxYearConfigService,
} from '../tax-year-config/tax-year-config.service';
import {
  ElectronicInvoiceFile,
  ElectronicInvoiceFileKind,
} from './entities/electronic-invoice-file.entity';
import {
  ElectronicInvoice,
  PaymentSource,
} from './entities/electronic-invoice.entity';
import { isElectronicPaymentCode } from './payment-means';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface InvoiceFileInput {
  filename: string;
  data: Buffer;
}

export interface RecordElectronicInvoiceInput {
  userId: string;
  invoice: ParsedInvoice;
  xml?: InvoiceFileInput | null;
  pdfs?: InvoiceFileInput[];
  sourceEmailId?: string | null;
  mailConnectionId?: string | null;
  // set by the configured-sender flow, which also creates the expense
  expenseId?: string | null;
}

export enum RecordOutcome {
  CREATED = 'created',
  EXISTING = 'existing',
  OUT_OF_RANGE = 'out_of_range',
}

export interface RecordResult {
  outcome: RecordOutcome;
  invoiceId: string | null;
}

/** The fiscal bookkeeping only keeps invoices issued on/after the floor. */
export function isWithinFiscalRange(
  issueDate: string,
  earliestFiscalYear: number | null,
): boolean {
  if (earliestFiscalYear === null || !ISO_DATE.test(issueDate)) {
    return false;
  }
  return issueDate >= fiscalFloor(earliestFiscalYear);
}

// Single writer of electronic_invoices, shared by the fiscal Gmail scan and
// the configured-sender expense flow (MailIngestionService). Only depends on
// TypeORM so the mail module can use it without an import cycle.
//
// Idempotent through the unique (user_id, cufe): the first flow inserts the
// row with its files; a later one only fills expense_id when it is missing.
@Injectable()
export class ElectronicInvoiceStoreService {
  constructor(
    @InjectRepository(ElectronicInvoice)
    private readonly invoicesRepository: Repository<ElectronicInvoice>,
    private readonly taxYears: TaxYearConfigService,
  ) {}

  async record(input: RecordElectronicInvoiceInput): Promise<RecordResult> {
    const earliest = await this.taxYears.earliestFiscalYear();
    if (!isWithinFiscalRange(input.invoice.issueDate, earliest)) {
      return { outcome: RecordOutcome.OUT_OF_RANGE, invoiceId: null };
    }

    const { invoice } = input;
    return this.invoicesRepository.manager.transaction(async (manager) => {
      const inserted = await manager
        .createQueryBuilder()
        .insert()
        .into(ElectronicInvoice)
        .values({
          userId: input.userId,
          cufe: invoice.cufe,
          invoiceNumber: invoice.number,
          issueDate: invoice.issueDate,
          issuerNit: invoice.issuerNit,
          issuerName: invoice.issuerName,
          subtotal: invoice.subtotal ?? null,
          taxIva: invoice.taxIva ?? 0,
          totalAmount: invoice.total,
          currency: invoice.currency,
          paymentMeansCode: invoice.paymentMeansCode ?? null,
          isElectronicPayment: isElectronicPaymentCode(
            invoice.paymentMeansCode,
          ),
          paymentSource: PaymentSource.INVOICE,
          sourceEmailId: input.sourceEmailId ?? null,
          mailConnectionId: input.mailConnectionId ?? null,
          expenseId: input.expenseId ?? null,
        })
        .orIgnore()
        .returning(['id'])
        .execute();
      const id = (inserted.raw as { id: string }[])[0]?.id;

      if (id) {
        const files = this.files(id, input);
        if (files.length > 0) {
          await manager
            .createQueryBuilder()
            .insert()
            .into(ElectronicInvoiceFile)
            .values(files)
            .execute();
        }
        return { outcome: RecordOutcome.CREATED, invoiceId: id };
      }

      if (input.expenseId) {
        // the fiscal scan got here first: link the expense, never overwrite
        await manager
          .createQueryBuilder()
          .update(ElectronicInvoice)
          .set({ expenseId: input.expenseId })
          .where('user_id = :userId AND cufe = :cufe AND expense_id IS NULL', {
            userId: input.userId,
            cufe: invoice.cufe,
          })
          .execute();
      }
      return { outcome: RecordOutcome.EXISTING, invoiceId: null };
    });
  }

  private files(
    invoiceId: string,
    input: RecordElectronicInvoiceInput,
  ): Partial<ElectronicInvoiceFile>[] {
    const files: Partial<ElectronicInvoiceFile>[] = [];
    if (input.xml) {
      files.push({
        invoiceId,
        kind: ElectronicInvoiceFileKind.XML,
        filename: input.xml.filename || `${input.invoice.number}.xml`,
        mimeType: 'application/xml',
        sizeBytes: input.xml.data.byteLength,
        data: input.xml.data,
      });
    }
    for (const pdf of input.pdfs ?? []) {
      files.push({
        invoiceId,
        kind: ElectronicInvoiceFileKind.PDF,
        filename: pdf.filename || `${input.invoice.number}.pdf`,
        mimeType: 'application/pdf',
        sizeBytes: pdf.data.byteLength,
        data: pdf.data,
      });
    }
    return files;
  }
}
