// Pure computation of the tax threshold dashboard. Every legal value
// (thresholds, rates, alert levels, UVT) comes from tax_year_config; the SQL
// layer (TaxDashboardService) only feeds the aggregates below.

export enum ThresholdLevel {
  OK = 'ok',
  // >= first alert level of the year (70 by default)
  NEAR = 'near',
  // >= second alert level of the year (90 by default)
  CRITICAL = 'critical',
  // >= 100 %
  EXCEEDED = 'exceeded',
}

export enum TaxDashboardMetric {
  CONSIGNACIONES = 'consignaciones',
  CREDIT_CARD_CONSUMPTION = 'credit_card_consumption',
  PURCHASES = 'purchases',
  GROSS_INCOME = 'gross_income',
}

// Tags that are not deductions (income and withholding): reported, but with
// no deductible amount.
const NON_DEDUCTIBLE_TAGS = new Set([
  'rendimientos_financieros',
  'retencion_fuente',
]);
const GMF_TAG = 'gmf_4x1000';

export interface TaxDashboardConfig {
  uvt: number | null;
  declarationThresholdUvt: number;
  invoiceDeductionRate: number;
  invoiceDeductionCapUvt: number;
  gmfDeductibleRate: number;
  alertLevels: number[];
}

export interface TaxDashboardAggregates {
  // credits on non-credit-card bank accounts
  consignacionesTotal: number;
  // part of the above confirmed as internal transfers
  consignacionesInternal: number;
  // debits on credit card statements
  creditCardConsumption: number;
  // expenses ledger, amount * exchange_rate, without loan payments
  expensesLedger: number;
  // debits on every bank account except confirmed internal transfers
  bankDebits: number;
  // Σ total_amount of the invoices eligible for the 1 % deduction
  eligibleInvoicesTotal: number;
  eligibleInvoicesCount: number;
  // Σ allocations per tax tag
  taxTagTotals: Record<string, number>;
}

export interface ThresholdIndicator {
  metric: string;
  amount: number;
  amountUvt: number | null;
  thresholdUvt: number;
  thresholdAmount: number | null;
  // 0..∞, null without UVT
  percent: number | null;
  level: ThresholdLevel | null;
}

export interface TaxTagSummary {
  taxTag: string;
  amount: number;
  amountUvt: number | null;
  // null for tags that are not deductions
  deductibleAmount: number | null;
  deductibleAmountUvt: number | null;
}

export interface InvoiceDeductionSummary {
  eligibleInvoices: number;
  eligibleTotal: number;
  rate: number;
  uncappedAmount: number;
  capUvt: number;
  capAmount: number | null;
  // min(uncapped, cap); the uncapped value while the UVT is missing
  amount: number;
  amountUvt: number | null;
  percent: number | null;
  level: ThresholdLevel | null;
}

export interface TaxDashboardResult {
  fiscalYear: number;
  uvt: number | null;
  uvtMissing: boolean;
  consignaciones: ThresholdIndicator;
  consignacionesReal: number;
  consignacionesInternalTransfers: number;
  creditCardConsumption: ThresholdIndicator;
  purchases: ThresholdIndicator;
  purchasesBankBased: number;
  grossIncome: ThresholdIndicator;
  invoiceDeduction: InvoiceDeductionSummary;
  taxTags: TaxTagSummary[];
  totalDeductions: number;
  totalDeductionsUvt: number | null;
}

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function hasUvt(uvt: number | null): uvt is number {
  return uvt !== null && uvt !== undefined && uvt > 0;
}

export function toUvt(amount: number, uvt: number | null): number | null {
  return hasUvt(uvt) ? Math.round((amount / uvt) * 10000) / 10000 : null;
}

/**
 * Level of a usage percentage. `alertLevels` are the year's levels in any
 * order: the lowest is NEAR and the next one CRITICAL; 100 % is EXCEEDED.
 */
export function thresholdLevel(
  percent: number,
  alertLevels: number[],
): ThresholdLevel {
  const levels = [...alertLevels]
    .filter((level) => Number.isFinite(level) && level > 0 && level < 100)
    .sort((a, b) => a - b);
  if (percent >= 100) {
    return ThresholdLevel.EXCEEDED;
  }
  if (levels.length > 1 && percent >= levels[1]) {
    return ThresholdLevel.CRITICAL;
  }
  if (levels.length > 0 && percent >= levels[0]) {
    return ThresholdLevel.NEAR;
  }
  return ThresholdLevel.OK;
}

// percent with 2 decimals; levels are evaluated on the exact ratio so a
// rounding never moves a value across a boundary
function usage(
  amount: number,
  limit: number | null,
  alertLevels: number[],
): { percent: number | null; level: ThresholdLevel | null } {
  if (limit === null || limit <= 0) {
    return { percent: null, level: null };
  }
  const exact = (amount / limit) * 100;
  return {
    percent: Math.round(exact * 100) / 100,
    level: thresholdLevel(exact, alertLevels),
  };
}

export function buildIndicator(
  metric: string,
  amount: number,
  thresholdUvt: number,
  uvt: number | null,
  alertLevels: number[],
): ThresholdIndicator {
  const value = roundMoney(amount);
  const thresholdAmount = hasUvt(uvt) ? roundMoney(thresholdUvt * uvt) : null;
  return {
    metric,
    amount: value,
    amountUvt: toUvt(value, uvt),
    thresholdUvt,
    thresholdAmount,
    ...usage(value, thresholdAmount, alertLevels),
  };
}

export function computeTaxDashboard(
  fiscalYear: number,
  config: TaxDashboardConfig,
  data: TaxDashboardAggregates,
): TaxDashboardResult {
  const uvt = hasUvt(config.uvt) ? config.uvt : null;
  const indicator = (metric: TaxDashboardMetric, amount: number) =>
    buildIndicator(
      metric,
      amount,
      config.declarationThresholdUvt,
      uvt,
      config.alertLevels,
    );

  const internal = roundMoney(data.consignacionesInternal);
  const real = roundMoney(
    data.consignacionesTotal - data.consignacionesInternal,
  );

  // 1 % of eligible electronic invoices, capped in UVT
  const uncapped = roundMoney(
    data.eligibleInvoicesTotal * config.invoiceDeductionRate,
  );
  const capAmount =
    uvt === null ? null : roundMoney(config.invoiceDeductionCapUvt * uvt);
  const deduction =
    capAmount === null ? uncapped : Math.min(uncapped, capAmount);

  const taxTags = Object.entries(data.taxTagTotals)
    .filter(([, amount]) => amount !== 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([taxTag, raw]): TaxTagSummary => {
      const amount = roundMoney(raw);
      const deductibleAmount = NON_DEDUCTIBLE_TAGS.has(taxTag)
        ? null
        : roundMoney(
            taxTag === GMF_TAG ? amount * config.gmfDeductibleRate : amount,
          );
      return {
        taxTag,
        amount,
        amountUvt: toUvt(amount, uvt),
        deductibleAmount,
        deductibleAmountUvt:
          deductibleAmount === null ? null : toUvt(deductibleAmount, uvt),
      };
    });
  const totalDeductions = roundMoney(
    taxTags.reduce((sum, tag) => sum + (tag.deductibleAmount ?? 0), 0),
  );

  return {
    fiscalYear,
    uvt,
    uvtMissing: uvt === null,
    consignaciones: indicator(
      TaxDashboardMetric.CONSIGNACIONES,
      data.consignacionesTotal,
    ),
    consignacionesReal: real,
    consignacionesInternalTransfers: internal,
    creditCardConsumption: indicator(
      TaxDashboardMetric.CREDIT_CARD_CONSUMPTION,
      data.creditCardConsumption,
    ),
    purchases: indicator(TaxDashboardMetric.PURCHASES, data.expensesLedger),
    purchasesBankBased: roundMoney(data.bankDebits),
    grossIncome: indicator(TaxDashboardMetric.GROSS_INCOME, real),
    invoiceDeduction: {
      eligibleInvoices: data.eligibleInvoicesCount,
      eligibleTotal: roundMoney(data.eligibleInvoicesTotal),
      rate: config.invoiceDeductionRate,
      uncappedAmount: uncapped,
      capUvt: config.invoiceDeductionCapUvt,
      capAmount,
      amount: deduction,
      amountUvt: toUvt(deduction, uvt),
      ...usage(uncapped, capAmount, config.alertLevels),
    },
    taxTags,
    totalDeductions,
    totalDeductionsUvt: toUvt(totalDeductions, uvt),
  };
}
