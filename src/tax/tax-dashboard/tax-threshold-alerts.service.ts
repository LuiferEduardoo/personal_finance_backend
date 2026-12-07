import { Injectable, Logger } from '@nestjs/common';
import { NotificationsService } from '../../notifications/notifications.service';
import { TaxYearConfigService } from '../tax-year-config/tax-year-config.service';
import { TaxDashboardService } from './tax-dashboard.service';
import { thresholdAlerts } from './threshold-alerts';

/**
 * Evaluates the filing thresholds of a user and leaves in-app alerts. Runs
 * after a statement commit, after an invoice sync and in a daily cron; it
 * NEVER throws towards those flows (everything is caught and logged) and is
 * idempotent thanks to the notification dedupe key.
 */
@Injectable()
export class TaxThresholdAlertsService {
  private readonly logger = new Logger(TaxThresholdAlertsService.name);

  constructor(
    private readonly dashboardService: TaxDashboardService,
    private readonly taxYears: TaxYearConfigService,
    private readonly notifications: NotificationsService,
  ) {}

  // returns how many new alerts were stored
  async evaluate(userId: string, fiscalYear: number): Promise<number> {
    try {
      const config = await this.taxYears.findOne(fiscalYear);
      if (!config || config.uvt === null) {
        // no year or no UVT: there is no level to alert about
        return 0;
      }
      const dashboard = await this.dashboardService.dashboard(
        userId,
        fiscalYear,
      );
      let created = 0;
      for (const alert of thresholdAlerts(dashboard)) {
        if (await this.notifications.notify(userId, alert)) {
          created++;
        }
      }
      return created;
    } catch (error) {
      this.logger.error(
        `Tax threshold evaluation of user ${userId} (${fiscalYear}) failed: ${(error as Error).message}`,
      );
      return 0;
    }
  }

  // fire and forget for the flows that trigger it
  schedule(userId: string, fiscalYears: Iterable<number>): void {
    for (const year of new Set(fiscalYears)) {
      void this.evaluate(userId, year);
    }
  }

  async evaluateAllUsers(fiscalYear: number): Promise<number> {
    let created = 0;
    try {
      const config = await this.taxYears.findOne(fiscalYear);
      if (!config || config.uvt === null) {
        return 0;
      }
      for (const userId of await this.dashboardService.usersWithData(
        fiscalYear,
      )) {
        created += await this.evaluate(userId, fiscalYear);
      }
    } catch (error) {
      this.logger.error(
        `Tax threshold evaluation of ${fiscalYear} failed: ${(error as Error).message}`,
      );
    }
    return created;
  }
}
