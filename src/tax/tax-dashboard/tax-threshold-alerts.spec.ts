import { NotificationType } from '../../notifications/entities/notification.entity';
import { NotificationsService } from '../../notifications/notifications.service';
import { TaxYearConfigService } from '../tax-year-config/tax-year-config.service';
import {
  computeTaxDashboard,
  TaxDashboardAggregates,
} from './tax-dashboard.calculator';
import { TaxDashboardService } from './tax-dashboard.service';
import { TaxThresholdAlertsService } from './tax-threshold-alerts.service';
import { thresholdAlerts, thresholdDedupeKey } from './threshold-alerts';

const UVT = 50000;
const THRESHOLD = 1400 * UVT;
const config = {
  uvt: UVT,
  declarationThresholdUvt: 1400,
  invoiceDeductionRate: 0.01,
  invoiceDeductionCapUvt: 240,
  gmfDeductibleRate: 0.5,
  alertLevels: [70, 90],
};
const aggregates = (
  overrides: Partial<TaxDashboardAggregates> = {},
): TaxDashboardAggregates => ({
  consignacionesTotal: 0,
  consignacionesInternal: 0,
  creditCardConsumption: 0,
  expensesLedger: 0,
  bankDebits: 0,
  eligibleInvoicesTotal: 0,
  eligibleInvoicesCount: 0,
  taxTagTotals: {},
  ...overrides,
});

describe('thresholdAlerts', () => {
  it('one alert per metric at its current level, with a stable dedupe key', () => {
    const alerts = thresholdAlerts(
      computeTaxDashboard(
        2027,
        config,
        aggregates({
          creditCardConsumption: THRESHOLD * 0.75,
          expensesLedger: THRESHOLD * 0.95,
          consignacionesTotal: THRESHOLD * 1.2,
          consignacionesInternal: THRESHOLD * 0.6,
        }),
      ),
    );
    expect(alerts.map((alert) => [alert.dedupeKey, alert.type])).toEqual([
      [
        'tax-threshold:consignaciones:2027:exceeded',
        NotificationType.TAX_THRESHOLD_CRITICAL,
      ],
      [
        'tax-threshold:credit_card_consumption:2027:near',
        NotificationType.TAX_THRESHOLD_NEAR,
      ],
      [
        'tax-threshold:purchases:2027:critical',
        NotificationType.TAX_THRESHOLD_CRITICAL,
      ],
      // gross income = 0.6 of the threshold: below 70 %
    ]);
  });

  it('is deterministic: evaluating twice yields the same keys', () => {
    const dashboard = computeTaxDashboard(
      2027,
      config,
      aggregates({ expensesLedger: THRESHOLD * 0.71 }),
    );
    expect(thresholdAlerts(dashboard)).toEqual(thresholdAlerts(dashboard));
    expect(thresholdDedupeKey('purchases', 2027, 'near' as never)).toBe(
      'tax-threshold:purchases:2027:near',
    );
  });

  it('nothing without UVT', () => {
    const dashboard = computeTaxDashboard(
      2027,
      { ...config, uvt: null },
      aggregates({ expensesLedger: 10 ** 12 }),
    );
    expect(thresholdAlerts(dashboard)).toEqual([]);
  });
});

describe('TaxThresholdAlertsService', () => {
  function setup(options: { failDashboard?: boolean; uvt?: number | null }) {
    const sent = new Set<string>();
    const notifications = {
      // emulates the unique (user_id, dedupe_key) + ON CONFLICT DO NOTHING
      notify: jest.fn((userId: string, input: { dedupeKey: string }) => {
        const key = `${userId}|${input.dedupeKey}`;
        const inserted = !sent.has(key);
        sent.add(key);
        return Promise.resolve(inserted);
      }),
    };
    const dashboardService = {
      dashboard: jest.fn(() =>
        options.failDashboard
          ? Promise.reject(new Error('db down'))
          : Promise.resolve(
              computeTaxDashboard(
                2027,
                config,
                aggregates({ expensesLedger: THRESHOLD * 0.9 }),
              ),
            ),
      ),
    };
    const taxYears = {
      findOne: jest.fn(() =>
        Promise.resolve({
          uvt: options.uvt === undefined ? UVT : options.uvt,
        }),
      ),
    };
    const service = new TaxThresholdAlertsService(
      dashboardService as unknown as TaxDashboardService,
      taxYears as unknown as TaxYearConfigService,
      notifications as unknown as NotificationsService,
    );
    return { service, notifications };
  }

  it('dedupes across evaluations', async () => {
    const { service, notifications } = setup({});
    expect(await service.evaluate('user-1', 2027)).toBe(1);
    expect(await service.evaluate('user-1', 2027)).toBe(0);
    expect(notifications.notify).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        dedupeKey: 'tax-threshold:purchases:2027:critical',
        type: NotificationType.TAX_THRESHOLD_CRITICAL,
      }),
    );
  });

  it('never throws towards the triggering flow', async () => {
    const { service, notifications } = setup({ failDashboard: true });
    await expect(service.evaluate('user-1', 2027)).resolves.toBe(0);
    expect(notifications.notify).not.toHaveBeenCalled();
  });

  it('skips the evaluation without UVT', async () => {
    const { service, notifications } = setup({ uvt: null });
    await expect(service.evaluate('user-1', 2027)).resolves.toBe(0);
    expect(notifications.notify).not.toHaveBeenCalled();
  });
});
