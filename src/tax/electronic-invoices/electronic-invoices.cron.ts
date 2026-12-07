import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ElectronicInvoiceScanService } from './electronic-invoice-scan.service';

const SCAN_LOCK = 'tax_electronic_invoice_scan';
const TIME_ZONE = 'America/Bogota';

// Daily safety net of the fiscal scan (same advisory lock pattern as
// MailCron): only one instance scans; the data is idempotent anyway.
@Injectable()
export class ElectronicInvoicesCron {
  private readonly logger = new Logger(ElectronicInvoicesCron.name);

  constructor(
    private readonly scanService: ElectronicInvoiceScanService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  // 05:00, after the nightly mail jobs
  @Cron('0 5 * * *', { timeZone: TIME_ZONE })
  async scanAll(): Promise<void> {
    try {
      const [row] = await this.dataSource.query(
        `SELECT pg_try_advisory_lock(hashtext($1)) AS locked`,
        [SCAN_LOCK],
      );
      if (!row?.locked) {
        this.logger.warn(`Another instance holds ${SCAN_LOCK}; skipped`);
        return;
      }
      try {
        await this.scanService.scanAll();
      } finally {
        // an advisory lock that is never released blocks the job forever
        await this.dataSource.query(`SELECT pg_advisory_unlock(hashtext($1))`, [
          SCAN_LOCK,
        ]);
      }
    } catch (error) {
      // swallowed and logged: an exception here would kill the scheduler
      this.logger.error(
        `Fiscal electronic invoice scan failed: ${(error as Error).message}`,
      );
    }
  }
}
