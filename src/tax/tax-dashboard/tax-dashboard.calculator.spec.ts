import {
  computeTaxDashboard,
  TaxDashboardAggregates,
  TaxDashboardConfig,
  thresholdLevel,
  ThresholdLevel,
} from './tax-dashboard.calculator';

const UVT = 50000;
// declaration threshold = 1400 UVT = 70,000,000 COP
const THRESHOLD = 1400 * UVT;

const config = (overrides: Partial<TaxDashboardConfig> = {}) => ({
  uvt: UVT,
  declarationThresholdUvt: 1400,
  invoiceDeductionRate: 0.01,
  invoiceDeductionCapUvt: 240,
  gmfDeductibleRate: 0.5,
  alertLevels: [70, 90],
  ...overrides,
});

const data = (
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

describe('thresholdLevel', () => {
  it.each([
    [69.99, ThresholdLevel.OK],
    [70, ThresholdLevel.NEAR],
    [89.99, ThresholdLevel.NEAR],
    [90, ThresholdLevel.CRITICAL],
    [99.99, ThresholdLevel.CRITICAL],
    [100, ThresholdLevel.EXCEEDED],
    [150, ThresholdLevel.EXCEEDED],
  ])('%p %% is %p', (percent, level) => {
    expect(thresholdLevel(percent, [70, 90])).toBe(level);
  });

  it('takes the levels from the config, in any order', () => {
    expect(thresholdLevel(60, [80, 50])).toBe(ThresholdLevel.NEAR);
    expect(thresholdLevel(85, [80, 50])).toBe(ThresholdLevel.CRITICAL);
    expect(thresholdLevel(85, [])).toBe(ThresholdLevel.OK);
  });
});

describe('computeTaxDashboard', () => {
  it('levels at exactly 70, 90 and 100 % of the threshold', () => {
    const at = (ratio: number) =>
      computeTaxDashboard(
        2027,
        config(),
        data({ creditCardConsumption: THRESHOLD * ratio }),
      ).creditCardConsumption;

    expect(at(0.7)).toMatchObject({
      percent: 70,
      level: ThresholdLevel.NEAR,
    });
    expect(at(0.9).level).toBe(ThresholdLevel.CRITICAL);
    expect(at(1).level).toBe(ThresholdLevel.EXCEEDED);
    expect(at(0.6999999).level).toBe(ThresholdLevel.OK);
    expect(at(1).amountUvt).toBe(1400);
    expect(at(1).thresholdAmount).toBe(THRESHOLD);
  });

  it('without UVT returns COP only, no levels and uvtMissing', () => {
    const result = computeTaxDashboard(
      2027,
      config({ uvt: null }),
      data({
        consignacionesTotal: 10_000_000,
        eligibleInvoicesTotal: 5_000_000_000,
        taxTagTotals: { gmf_4x1000: 1000 },
      }),
    );
    expect(result.uvtMissing).toBe(true);
    expect(result.consignaciones).toMatchObject({
      amount: 10_000_000,
      amountUvt: null,
      thresholdAmount: null,
      percent: null,
      level: null,
    });
    // no cap without UVT: the uncapped value is shown
    expect(result.invoiceDeduction.capAmount).toBeNull();
    expect(result.invoiceDeduction.amount).toBe(50_000_000);
    expect(result.taxTags[0].deductibleAmountUvt).toBeNull();
  });

  it('caps the 1% deduction at 240 UVT and keeps the uncapped value', () => {
    const cap = 240 * UVT; // 12,000,000
    const result = computeTaxDashboard(
      2027,
      config(),
      data({ eligibleInvoicesTotal: 2_000_000_000, eligibleInvoicesCount: 3 }),
    );
    expect(result.invoiceDeduction).toMatchObject({
      eligibleInvoices: 3,
      uncappedAmount: 20_000_000,
      capAmount: cap,
      amount: cap,
      amountUvt: 240,
      level: ThresholdLevel.EXCEEDED,
    });

    const below = computeTaxDashboard(
      2027,
      config(),
      data({ eligibleInvoicesTotal: 100_000_000 }),
    ).invoiceDeduction;
    expect(below.amount).toBe(1_000_000);
    expect(below.uncappedAmount).toBe(1_000_000);
  });

  it('GMF is deductible at gmf_deductible_rate; income tags are not deductions', () => {
    const result = computeTaxDashboard(
      2027,
      config(),
      data({
        taxTagTotals: {
          gmf_4x1000: 400_000,
          pila_salud: 1_000_000,
          rendimientos_financieros: 300_000,
        },
      }),
    );
    const byTag = Object.fromEntries(
      result.taxTags.map((tag) => [tag.taxTag, tag]),
    );
    expect(byTag.gmf_4x1000).toMatchObject({
      amount: 400_000,
      deductibleAmount: 200_000,
      deductibleAmountUvt: 4,
    });
    expect(byTag.pila_salud.deductibleAmount).toBe(1_000_000);
    expect(byTag.rendimientos_financieros.deductibleAmount).toBeNull();
    expect(result.totalDeductions).toBe(1_200_000);

    const otherRate = computeTaxDashboard(
      2027,
      config({ gmfDeductibleRate: 0.25 }),
      data({ taxTagTotals: { gmf_4x1000: 400_000 } }),
    );
    expect(otherRate.taxTags[0].deductibleAmount).toBe(100_000);
  });

  it('gross income excludes confirmed internal transfers; consignaciones keep them', () => {
    const result = computeTaxDashboard(
      2027,
      config(),
      data({
        consignacionesTotal: THRESHOLD,
        consignacionesInternal: THRESHOLD * 0.5,
      }),
    );
    expect(result.consignaciones.amount).toBe(THRESHOLD);
    expect(result.consignaciones.level).toBe(ThresholdLevel.EXCEEDED);
    expect(result.consignacionesInternalTransfers).toBe(THRESHOLD * 0.5);
    expect(result.consignacionesReal).toBe(THRESHOLD * 0.5);
    expect(result.grossIncome).toMatchObject({
      amount: THRESHOLD * 0.5,
      percent: 50,
      level: ThresholdLevel.OK,
    });
  });

  it('purchases come from the ledger; the bank figure is secondary', () => {
    const result = computeTaxDashboard(
      2027,
      config(),
      data({ expensesLedger: 1234.567, bankDebits: 999 }),
    );
    expect(result.purchases.amount).toBe(1234.57);
    expect(result.purchasesBankBased).toBe(999);
  });
});
