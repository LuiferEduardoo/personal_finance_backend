import { dayDiff, toCents } from './amounts';
import { BankTransactionType } from './entities/bank-transaction.entity';

// Suggestion matching, pure so the windows and tie-breaks are tested without
// a database. Both functions pair one-to-one and are deterministic: the same
// input always yields the same pairs, whatever the input order.

export const TRANSFER_WINDOW_DAYS = 2;
export const INVOICE_WINDOW_DAYS = 3;
export const INVOICE_AMOUNT_TOLERANCE = 1;

export interface TransferCandidate {
  id: string;
  accountId: string;
  transactionDate: string;
  amount: number;
  type: BankTransactionType;
}

export interface TransferPair {
  debitId: string;
  creditId: string;
}

// Debit in one own account <-> credit in ANOTHER own account, same amount
// (to the cent), |Δdate| <= 2 days. The caller passes only unpaired
// movements. Among several candidates the closest dates win, then the
// earliest debit, then ids.
export function matchInternalTransfers(
  candidates: TransferCandidate[],
): TransferPair[] {
  const debits = candidates.filter((c) => c.type === BankTransactionType.DEBIT);
  const credits = candidates.filter(
    (c) => c.type === BankTransactionType.CREDIT,
  );
  const options: {
    debit: TransferCandidate;
    credit: TransferCandidate;
    gap: number;
  }[] = [];
  for (const debit of debits) {
    for (const credit of credits) {
      if (debit.accountId === credit.accountId) {
        continue;
      }
      if (toCents(debit.amount) !== toCents(credit.amount)) {
        continue;
      }
      const gap = Math.abs(
        dayDiff(debit.transactionDate, credit.transactionDate),
      );
      if (gap <= TRANSFER_WINDOW_DAYS) {
        options.push({ debit, credit, gap });
      }
    }
  }
  options.sort(
    (a, b) =>
      a.gap - b.gap ||
      a.debit.transactionDate.localeCompare(b.debit.transactionDate) ||
      a.debit.id.localeCompare(b.debit.id) ||
      a.credit.id.localeCompare(b.credit.id),
  );

  const taken = new Set<string>();
  const pairs: TransferPair[] = [];
  for (const { debit, credit } of options) {
    if (taken.has(debit.id) || taken.has(credit.id)) {
      continue;
    }
    taken.add(debit.id);
    taken.add(credit.id);
    pairs.push({ debitId: debit.id, creditId: credit.id });
  }
  return pairs;
}

export interface InvoiceDebitCandidate {
  id: string;
  transactionDate: string;
  amount: number;
}

export interface InvoiceCandidate {
  id: string;
  issueDate: string;
  totalAmount: number;
}

export interface InvoiceLink {
  transactionId: string;
  invoiceId: string;
}

// Debit whose amount is within ±1 COP of an unlinked invoice's total and
// |Δdate| <= 3 days. The caller passes only debits without a link and
// invoices not linked (nor suggested) to any movement. Closest amount wins,
// then closest date, then dates and ids.
export function matchInvoiceLinks(
  debits: InvoiceDebitCandidate[],
  invoices: InvoiceCandidate[],
): InvoiceLink[] {
  const tolerance = toCents(INVOICE_AMOUNT_TOLERANCE);
  const options: {
    debit: InvoiceDebitCandidate;
    invoice: InvoiceCandidate;
    amountGap: number;
    dateGap: number;
  }[] = [];
  for (const debit of debits) {
    for (const invoice of invoices) {
      const amountGap = Math.abs(
        toCents(debit.amount) - toCents(invoice.totalAmount),
      );
      if (amountGap > tolerance) {
        continue;
      }
      const dateGap = Math.abs(
        dayDiff(invoice.issueDate, debit.transactionDate),
      );
      if (dateGap <= INVOICE_WINDOW_DAYS) {
        options.push({ debit, invoice, amountGap, dateGap });
      }
    }
  }
  options.sort(
    (a, b) =>
      a.amountGap - b.amountGap ||
      a.dateGap - b.dateGap ||
      a.debit.transactionDate.localeCompare(b.debit.transactionDate) ||
      a.debit.id.localeCompare(b.debit.id) ||
      a.invoice.id.localeCompare(b.invoice.id),
  );

  const taken = new Set<string>();
  const links: InvoiceLink[] = [];
  for (const { debit, invoice } of options) {
    if (taken.has(debit.id) || taken.has(invoice.id)) {
      continue;
    }
    taken.add(debit.id);
    taken.add(invoice.id);
    links.push({ transactionId: debit.id, invoiceId: invoice.id });
  }
  return links;
}
