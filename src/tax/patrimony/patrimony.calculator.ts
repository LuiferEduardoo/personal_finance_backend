// Pure pieces of the Dec-31 patrimony.
import { summarizeLoan } from '../../loans/loans.service';
import { LoanInstallment } from '../../loans/entities/loan-installment.entity';
import {
  buildIndicator,
  roundMoney,
  ThresholdIndicator,
} from '../tax-dashboard/tax-dashboard.calculator';
import { effectiveValue, ValuedItem } from './patrimony-value';

export { effectiveValue };
export type { ValuedItem };

export type ItemKind = 'asset' | 'liability';

export interface PatrimonySummary {
  grossPatrimony: number;
  totalLiabilities: number;
  netPatrimony: number;
  // gross patrimony against patrimony_threshold_uvt
  threshold: ThresholdIndicator;
}

export function summarizePatrimony(
  items: ValuedItem[],
  config: {
    uvt: number | null;
    patrimonyThresholdUvt: number;
    alertLevels: number[];
  },
): PatrimonySummary {
  let gross = 0;
  let liabilities = 0;
  for (const item of items) {
    if (item.kind === 'liability') {
      liabilities += effectiveValue(item);
    } else {
      gross += effectiveValue(item);
    }
  }
  gross = roundMoney(gross);
  liabilities = roundMoney(liabilities);
  return {
    grossPatrimony: gross,
    totalLiabilities: liabilities,
    netPatrimony: roundMoney(gross - liabilities),
    threshold: buildIndicator(
      'gross_patrimony',
      gross,
      config.patrimonyThresholdUvt,
      config.uvt,
      config.alertLevels,
    ),
  };
}

export interface BalanceRow {
  id: string;
  amount: number;
  balanceAfter: number;
}

/**
 * Closing balance among the movements of an account's LAST day. Rows of one
 * statement share their insert time, so the order inside a day is recovered
 * from the balances: a row is followed by another when that other's balance
 * differs from it by exactly the other's amount (whatever the bank's sign
 * convention). The closing row is the one nobody follows; if the chain is
 * ambiguous, the last row of the input order wins.
 */
export function closingBalance(rows: BalanceRow[]): number | null {
  if (rows.length === 0) {
    return null;
  }
  const close = (a: number, b: number) => Math.abs(a - b) < 0.005;
  const closing = rows.filter(
    (row) =>
      !rows.some(
        (other) =>
          other.id !== row.id &&
          close(Math.abs(other.balanceAfter - row.balanceAfter), other.amount),
      ),
  );
  const pick = closing.length === 1 ? closing[0] : rows[rows.length - 1];
  return pick.balanceAfter;
}

export interface InstallmentAt {
  status: string;
  sequenceNumber: number;
  principalAmount: number;
  interestAmount: number;
  chargesAmount: number;
  paidOn: string | null;
}

/**
 * Outstanding principal of a loan at `asOf`, through summarizeLoan: an
 * installment paid after `asOf` still counted as pending on that date.
 * (Prepayments after `asOf` regenerate the schedule and are not undone.)
 */
export function loanPrincipalAt(
  installments: InstallmentAt[],
  asOf: string,
): number {
  const atDate = installments.map((item) => ({
    ...item,
    status:
      item.status === 'paid' && item.paidOn !== null && item.paidOn > asOf
        ? 'pending'
        : item.status,
  }));
  return summarizeLoan(atDate as unknown as LoanInstallment[])
    .outstandingPrincipal;
}

export interface AutoItemSpec {
  sourceRef: string;
  kind: ItemKind;
  category: string;
  description: string;
  accountId: string | null;
  autoValue: number;
  autoAsOf: string | null;
}

export interface ExistingAutoItem {
  id: string;
  sourceRef: string | null;
  declaredValue: number | null;
  hasFiles: boolean;
}

export interface AutoItemPlan {
  inserts: AutoItemSpec[];
  updates: { id: string; spec: AutoItemSpec }[];
  // auto items whose source vanished and hold nothing of the user's
  removals: string[];
  // auto items whose source vanished but the user declared/attached something:
  // kept, with auto_value cleared
  clears: string[];
}

/**
 * Idempotent refresh of the AUTO items. Matching is by source_ref; an update
 * only touches the computed columns (kind, category, description, account,
 * auto_value, auto_as_of), never declared_value or notes. MANUAL items are
 * not part of `existing`, so they are never touched.
 */
export function planAutoItems(
  existing: ExistingAutoItem[],
  computed: AutoItemSpec[],
): AutoItemPlan {
  const byRef = new Map(
    existing
      .filter((item) => item.sourceRef !== null)
      .map((item) => [item.sourceRef as string, item]),
  );
  const plan: AutoItemPlan = {
    inserts: [],
    updates: [],
    removals: [],
    clears: [],
  };
  const seen = new Set<string>();
  for (const spec of computed) {
    if (seen.has(spec.sourceRef)) {
      continue;
    }
    seen.add(spec.sourceRef);
    const current = byRef.get(spec.sourceRef);
    if (current) {
      plan.updates.push({ id: current.id, spec });
    } else {
      plan.inserts.push(spec);
    }
  }
  for (const item of existing) {
    if (item.sourceRef !== null && seen.has(item.sourceRef)) {
      continue;
    }
    if (item.declaredValue !== null || item.hasFiles) {
      plan.clears.push(item.id);
    } else {
      plan.removals.push(item.id);
    }
  }
  return plan;
}
