import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TaxThresholdAlertsService } from './tax-threshold-alerts.service';

const ALERTS_LOCK = 'tax_threshold_alerts';
const TIME_ZONE = 'America/Bogota';

// current calendar year in Bogota
export function currentFiscalYear(now: Date = new Date()): number {
  return Number(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: TIME_ZONE,
      year: 'numeric',
    }).format(now),
  );
}

// Daily safety net of the threshold alerts (advisory lock pattern of
// MailCron): only one instance evaluates; notifications dedupe anyway.
@Injectable()
export class TaxThresholdAlertsCron {
  private readonly logger = new Logger(TaxThresholdAlertsCron.name);

  constructor(
    private readonly alerts: TaxThresholdAlertsService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  // 06:00, after the 05:00 fiscal invoice scan
  @Cron('0 6 * * *', { timeZone: TIME_ZONE })
  async evaluate(): Promise<void> {
    try {
      const [row] = await this.dataSource.query(
        `SELECT pg_try_advisory_lock(hashtext($1)) AS locked`,
        [ALERTS_LOCK],
      );
      if (!row?.locked) {
        this.logger.warn(`Another instance holds ${ALERTS_LOCK}; skipped`);
        return;
      }
      try {
        // the previous year too: its last statements arrive in January
        const year = currentFiscalYear();
        let created = 0;
        for (const fiscalYear of [year - 1, year]) {
          created += await this.alerts.evaluateAllUsers(fiscalYear);
        }
        if (created > 0) {
          this.logger.log(`Tax threshold alerts created: ${created}`);
        }
      } finally {
        await this.dataSource.query(`SELECT pg_advisory_unlock(hashtext($1))`, [
          ALERTS_LOCK,
        ]);
      }
    } catch (error) {
      this.logger.error(
        `Tax threshold alerts failed: ${(error as Error).message}`,
      );
    }
  }
}
