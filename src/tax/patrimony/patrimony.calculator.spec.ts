import { ThresholdLevel } from '../tax-dashboard/tax-dashboard.calculator';
import {
  AutoItemSpec,
  closingBalance,
  loanPrincipalAt,
  planAutoItems,
  summarizePatrimony,
} from './patrimony.calculator';
import { bankItems, investmentItems, loanItems } from './patrimony.service';

const spec = (sourceRef: string, autoValue = 100): AutoItemSpec => ({
  sourceRef,
  kind: 'asset',
  category: 'bank_account',
  description: sourceRef,
  accountId: null,
  autoValue,
  autoAsOf: '2027-12-31',
});

describe('closingBalance', () => {
  it('follows the balance chain regardless of the input order', () => {
    // opening 1000 -> -200 (800) -> +500 (1300) -> -100 (1200)
    const rows = [
      { id: 'c', amount: 100, balanceAfter: 1200 },
      { id: 'a', amount: 200, balanceAfter: 800 },
      { id: 'b', amount: 500, balanceAfter: 1300 },
    ];
    expect(closingBalance(rows)).toBe(1200);
  });

  it('single row and empty input', () => {
    expect(closingBalance([{ id: 'a', amount: 5, balanceAfter: 42 }])).toBe(42);
    expect(closingBalance([])).toBeNull();
  });

  it('falls back to the last row when the chain is ambiguous', () => {
    const rows = [
      { id: 'a', amount: 1, balanceAfter: 10 },
      { id: 'b', amount: 1, balanceAfter: 50 },
    ];
    expect(closingBalance(rows)).toBe(50);
  });
});

describe('loanPrincipalAt', () => {
  const installment = (
    sequenceNumber: number,
    status: string,
    paidOn: string | null,
  ) => ({
    sequenceNumber,
    status,
    paidOn,
    principalAmount: 1000,
    interestAmount: 10,
    chargesAmount: 0,
  });

  it('counts installments paid after the date as still pending', () => {
    const rows = [
      installment(1, 'paid', '2027-11-30'),
      installment(2, 'paid', '2028-01-15'),
      installment(3, 'pending', null),
    ];
    expect(loanPrincipalAt(rows, '2027-12-31')).toBe(2000);
    expect(loanPrincipalAt(rows, '2028-12-31')).toBe(1000);
  });
});

describe('planAutoItems', () => {
  it('is idempotent: a second preload only updates', () => {
    const computed = [spec('bank_account:1'), spec('loan:1')];
    const first = planAutoItems([], computed);
    expect(first.inserts.map((item) => item.sourceRef)).toEqual([
      'bank_account:1',
      'loan:1',
    ]);

    const existing = [
      {
        id: 'i1',
        sourceRef: 'bank_account:1',
        declaredValue: 999,
        hasFiles: false,
      },
      { id: 'i2', sourceRef: 'loan:1', declaredValue: null, hasFiles: false },
    ];
    const second = planAutoItems(existing, [
      spec('bank_account:1', 150),
      spec('loan:1'),
    ]);
    expect(second.inserts).toEqual([]);
    expect(second.removals).toEqual([]);
    expect(second.updates).toEqual([
      { id: 'i1', spec: spec('bank_account:1', 150) },
      { id: 'i2', spec: spec('loan:1') },
    ]);
    // the update carries only computed columns, never declaredValue
    expect(Object.keys(second.updates[0].spec)).not.toContain('declaredValue');
  });

  it('a vanished source is removed, unless the user declared or attached something', () => {
    const plan = planAutoItems(
      [
        {
          id: 'gone',
          sourceRef: 'loan:1',
          declaredValue: null,
          hasFiles: false,
        },
        {
          id: 'declared',
          sourceRef: 'loan:2',
          declaredValue: 5,
          hasFiles: false,
        },
        {
          id: 'files',
          sourceRef: 'loan:3',
          declaredValue: null,
          hasFiles: true,
        },
      ],
      [],
    );
    expect(plan.removals).toEqual(['gone']);
    expect(plan.clears).toEqual(['declared', 'files']);
  });
});

describe('summarizePatrimony', () => {
  const config = {
    uvt: 50000,
    patrimonyThresholdUvt: 4500,
    alertLevels: [70, 90],
  };

  it('declared value wins; gross vs liabilities vs net, against the threshold', () => {
    const summary = summarizePatrimony(
      [
        { kind: 'asset', autoValue: 100_000_000, declaredValue: 120_000_000 },
        { kind: 'asset', autoValue: 50_000_000, declaredValue: null },
        { kind: 'liability', autoValue: 30_000_000, declaredValue: null },
        { kind: 'asset', autoValue: null, declaredValue: null },
      ],
      config,
    );
    expect(summary).toMatchObject({
      grossPatrimony: 170_000_000,
      totalLiabilities: 30_000_000,
      netPatrimony: 140_000_000,
    });
    // 4500 UVT = 225,000,000
    expect(summary.threshold.thresholdAmount).toBe(225_000_000);
    expect(summary.threshold.level).toBe(ThresholdLevel.NEAR);
  });

  it('without UVT, no level', () => {
    const summary = summarizePatrimony([], { ...config, uvt: null });
    expect(summary.threshold.level).toBeNull();
  });
});

describe('auto item mappers', () => {
  it('bank: the closing balance; a card is a positive liability', () => {
    const items = bankItems([
      {
        id: 't1',
        account_id: 'acc',
        name: 'Ahorros',
        amount: '100',
        balance_after: '900',
        day: '2027-12-30',
        is_card: false,
      },
      {
        id: 't2',
        account_id: 'acc',
        name: 'Ahorros',
        amount: '50',
        balance_after: '850',
        day: '2027-12-30',
        is_card: false,
      },
      {
        id: 't3',
        account_id: 'card',
        name: 'Visa',
        amount: '10',
        balance_after: '-1200.5',
        day: '2027-12-20',
        is_card: true,
      },
    ]);
    expect(items).toEqual([
      expect.objectContaining({
        sourceRef: 'bank_account:acc',
        kind: 'asset',
        category: 'bank_account',
        autoValue: 850,
        autoAsOf: '2027-12-30',
      }),
      expect.objectContaining({
        sourceRef: 'bank_account:card',
        kind: 'liability',
        category: 'credit_card',
        autoValue: 1200.5,
      }),
    ]);
  });

  it('loans: outstanding principal at Dec 31; paid off ones are skipped', () => {
    const row = (
      id: string,
      seq: number,
      status: string,
      paid: string | null,
    ) => ({
      id,
      name: id,
      status,
      sequence_number: seq,
      principal_amount: '500',
      interest_amount: '5',
      charges_amount: '0',
      paid_on: paid,
    });
    const items = loanItems(
      [
        row('car', 1, 'paid', '2027-06-01'),
        row('car', 2, 'pending', null),
        row('old', 1, 'paid', '2027-03-01'),
      ],
      '2027-12-31',
    );
    expect(items).toEqual([
      expect.objectContaining({
        sourceRef: 'loan:car',
        kind: 'liability',
        autoValue: 500,
      }),
    ]);
  });

  it('investments: market value plus broker cash', () => {
    expect(
      investmentItems([
        {
          account_id: 'xtb',
          name: 'XTB',
          day: '2027-12-31',
          market_value_base: '1000.123456',
          cash_base: '10',
        },
      ]),
    ).toEqual([
      expect.objectContaining({
        sourceRef: 'investment:xtb',
        autoValue: 1010.12,
      }),
    ]);
  });
});
