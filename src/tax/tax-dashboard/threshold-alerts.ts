import { NotificationType } from '../../notifications/entities/notification.entity';
import { NotifyInput } from '../../notifications/notifications.service';
import {
  TaxDashboardMetric,
  TaxDashboardResult,
  ThresholdIndicator,
  ThresholdLevel,
} from './tax-dashboard.calculator';

const METRIC_LABELS: Record<TaxDashboardMetric, string> = {
  [TaxDashboardMetric.CONSIGNACIONES]: 'Consignaciones bancarias',
  [TaxDashboardMetric.CREDIT_CARD_CONSUMPTION]:
    'Consumos con tarjeta de crédito',
  [TaxDashboardMetric.PURCHASES]: 'Compras y consumos',
  [TaxDashboardMetric.GROSS_INCOME]: 'Ingresos brutos',
};

export function thresholdDedupeKey(
  metric: string,
  fiscalYear: number,
  level: ThresholdLevel,
): string {
  return `tax-threshold:${metric}:${fiscalYear}:${level}`;
}

const formatCop = (value: number) =>
  `$${Math.round(value).toLocaleString('es-CO')}`;

/**
 * In-app alerts for the filing thresholds of a dashboard: one per metric at
 * its CURRENT level (near, critical or exceeded), deduplicated by
 * `tax-threshold:<metric>:<year>:<level>`, so evaluating again (cron,
 * another commit) never repeats one. Nothing without UVT: no level is known.
 */
export function thresholdAlerts(dashboard: TaxDashboardResult): NotifyInput[] {
  const indicators: ThresholdIndicator[] = [
    dashboard.consignaciones,
    dashboard.creditCardConsumption,
    dashboard.purchases,
    dashboard.grossIncome,
  ];
  const alerts: NotifyInput[] = [];
  for (const indicator of indicators) {
    const { level, percent } = indicator;
    if (level === null || percent === null || level === ThresholdLevel.OK) {
      continue;
    }
    const label =
      METRIC_LABELS[indicator.metric as TaxDashboardMetric] ?? indicator.metric;
    const exceeded = level === ThresholdLevel.EXCEEDED;
    alerts.push({
      type:
        level === ThresholdLevel.NEAR
          ? NotificationType.TAX_THRESHOLD_NEAR
          : NotificationType.TAX_THRESHOLD_CRITICAL,
      title: exceeded
        ? `${label} ${dashboard.fiscalYear}: tope para declarar superado`
        : `${label} ${dashboard.fiscalYear}: ${Math.floor(percent)} % del tope para declarar`,
      body:
        `${formatCop(indicator.amount)} de ${formatCop(indicator.thresholdAmount ?? 0)} ` +
        `(${indicator.thresholdUvt} UVT).` +
        (exceeded
          ? ' Por este criterio estarías obligado a declarar renta.'
          : ''),
      link: '/impuestos',
      dedupeKey: thresholdDedupeKey(
        indicator.metric,
        dashboard.fiscalYear,
        level,
      ),
    });
  }
  return alerts;
}
