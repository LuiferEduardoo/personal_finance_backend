import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { issueDateRange } from '../electronic-invoices/electronic-invoices.service';
import { isEligibleFor1Percent } from '../electronic-invoices/eligibility';
import { ElectronicInvoiceFile } from '../electronic-invoices/entities/electronic-invoice-file.entity';
import { ElectronicInvoice } from '../electronic-invoices/entities/electronic-invoice.entity';
import { effectiveValue } from '../patrimony/patrimony.calculator';
import { PatrimonyService } from '../patrimony/patrimony.service';
import { TaxDashboardService } from '../tax-dashboard/tax-dashboard.service';
import {
  buildSupportsZip,
  buildTaxWorkbook,
  ExportMovementRow,
  SupportFile,
  TaxExportData,
} from './tax-export.builder';

interface MovementSqlRow {
  date: string;
  account: string;
  description: string;
  type: string;
  amount: string;
  tax_tag: string;
  allocated: string;
  source: string;
}

// Loads a fiscal year for the accountant: the xlsx workbook and the zip of
// support files. Personal scale: everything is built in memory.
@Injectable()
export class TaxExportService {
  constructor(
    private readonly dashboardService: TaxDashboardService,
    private readonly patrimonyService: PatrimonyService,
    @InjectRepository(ElectronicInvoice)
    private readonly invoicesRepository: Repository<ElectronicInvoice>,
    @InjectRepository(ElectronicInvoiceFile)
    private readonly invoiceFilesRepository: Repository<ElectronicInvoiceFile>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async workbook(userId: string, fiscalYear: number): Promise<Buffer> {
    return buildTaxWorkbook(await this.exportData(userId, fiscalYear));
  }

  async exportData(userId: string, fiscalYear: number): Promise<TaxExportData> {
    // also validates that the year is configured
    const dashboard = await this.dashboardService.dashboard(userId, fiscalYear);
    const [invoices, movements, patrimony] = await Promise.all([
      this.invoicesOfYear(userId, fiscalYear),
      this.movements(userId, fiscalYear),
      this.patrimony(userId, fiscalYear),
    ]);
    return {
      fiscalYear,
      dashboard,
      invoices: invoices.map((invoice) => ({
        cufe: invoice.cufe,
        invoiceNumber: invoice.invoiceNumber,
        issueDate: invoice.issueDate,
        issuerNit: invoice.issuerNit,
        issuerName: invoice.issuerName,
        subtotal: invoice.subtotal,
        taxIva: invoice.taxIva,
        totalAmount: invoice.totalAmount,
        currency: invoice.currency,
        paymentMeansCode: invoice.paymentMeansCode,
        isElectronicPayment: invoice.isElectronicPayment,
        paymentSource: invoice.paymentSource,
        taxClassification: invoice.taxClassification,
        eligible: isEligibleFor1Percent(invoice),
      })),
      movements,
      patrimony,
    };
  }

  async supportsZip(userId: string, fiscalYear: number): Promise<Uint8Array> {
    const files: SupportFile[] = [];
    const invoices = await this.invoicesOfYear(userId, fiscalYear);
    if (invoices.length) {
      const byId = new Map(invoices.map((invoice) => [invoice.id, invoice]));
      const invoiceFiles = await this.invoiceFilesRepository.find({
        where: { invoiceId: In([...byId.keys()]) },
        order: { createdAt: 'ASC' },
      });
      for (const file of invoiceFiles) {
        const invoice = byId.get(file.invoiceId)!;
        files.push({
          folder: 'facturas',
          prefix: `${invoice.issueDate}_${invoice.invoiceNumber}`,
          filename: withExtension(file.filename, `.${file.kind}`),
          data: file.data,
        });
      }
    }
    for (const { item, file } of await this.patrimonyService.filesOfYear(
      userId,
      fiscalYear,
    )) {
      files.push({
        folder: 'patrimonio',
        prefix: `${item.category}_${item.description}`,
        filename: withExtension(file.filename, '.pdf'),
        data: file.data,
      });
    }
    return buildSupportsZip(files);
  }

  private invoicesOfYear(
    userId: string,
    fiscalYear: number,
  ): Promise<ElectronicInvoice[]> {
    const [from, to] = issueDateRange(fiscalYear);
    return this.invoicesRepository
      .createQueryBuilder('invoice')
      .where('invoice.user_id = :userId', { userId })
      .andWhere('invoice.issue_date >= :from AND invoice.issue_date < :to', {
        from,
        to,
      })
      .orderBy('invoice.issue_date', 'ASC')
      .addOrderBy('invoice.invoice_number', 'ASC')
      .getMany();
  }

  // one row per tax tag allocation of the year
  private async movements(
    userId: string,
    fiscalYear: number,
  ): Promise<ExportMovementRow[]> {
    const [from, to] = issueDateRange(fiscalYear);
    const rows = await this.dataSource.query<MovementSqlRow[]>(
      `SELECT to_char(t.transaction_date, 'YYYY-MM-DD') AS date, pm.name AS account,
              t.description, t.type, t.amount, a.tax_tag, a.amount AS allocated, a.source
       FROM bank_transaction_tax_tags a
       JOIN bank_transactions t ON t.id = a.transaction_id
       JOIN payment_methods pm ON pm.id = t.account_id
       WHERE t.user_id = $1 AND t.transaction_date >= $2 AND t.transaction_date < $3
       ORDER BY t.transaction_date, pm.name, t.id, a.tax_tag`,
      [userId, from, to],
    );
    return rows.map((row) => ({
      date: row.date,
      account: row.account,
      description: row.description,
      type: row.type,
      amount: Number(row.amount),
      taxTag: row.tax_tag,
      allocated: Number(row.allocated),
      source: row.source,
    }));
  }

  private async patrimony(
    userId: string,
    fiscalYear: number,
  ): Promise<TaxExportData['patrimony']> {
    const snapshot = await this.patrimonyService.findSnapshot(
      userId,
      fiscalYear,
    );
    if (!snapshot) {
      return null;
    }
    const items = await this.patrimonyService.items(userId, snapshot.id);
    const files = await this.patrimonyService.fileInfos(
      items.map((item) => item.id),
    );
    return {
      status: snapshot.status,
      summary: await this.patrimonyService.summary(userId, snapshot),
      rows: items.map((item) => ({
        kind: item.kind,
        category: item.category,
        description: item.description,
        source: item.source,
        autoValue: item.autoValue,
        autoAsOf: item.autoAsOf,
        declaredValue: item.declaredValue,
        effectiveValue: effectiveValue(item),
        notes: item.notes,
        supports: files.get(item.id)?.length ?? 0,
      })),
    };
  }
}

function withExtension(filename: string, extension: string): string {
  return filename.toLowerCase().endsWith(extension)
    ? filename
    : `${filename}${extension}`;
}
