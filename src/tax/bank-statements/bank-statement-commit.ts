import { addDays } from './amounts';
import { BankLedgerStore, NewBankTransaction } from './bank-ledger.store';
import { hashDraftRows, isImportable } from './bank-statement-parsing';
import { BankTransactionDraft } from './dto/bank-statement-draft.dto';
import {
  INVOICE_WINDOW_DAYS,
  TRANSFER_WINDOW_DAYS,
  matchInternalTransfers,
  matchInvoiceLinks,
} from './matching';
import { planRuleTags } from './tax-tag-rules';

export interface PersistStatementInput {
  userId: string;
  accountId: string;
  statementId: string;
  rows: BankTransactionDraft[];
}

export interface PersistStatementResult {
  inserted: number;
  skippedDuplicates: number;
  skippedErrors: number;
  ruleTagged: number;
  transferSuggestions: number;
  invoiceSuggestions: number;
}

// Everything a statement commit writes, meant to run inside ONE database
// transaction (the store wraps its manager):
// 1. insert with ON CONFLICT DO NOTHING on (user_id, dedupe_hash): rows
//    already brought by an overlapping statement are skipped;
// 2. keyword rules tag the NEW movements (they have no manual tags yet);
// 3. suggestions: internal transfers and invoice links around the new dates.
// Hashes and occurrence indexes are recomputed here, never trusted from the
// (client-editable) draft.
export async function persistStatement(
  store: BankLedgerStore,
  input: PersistStatementInput,
): Promise<PersistStatementResult> {
  const { userId, accountId, statementId } = input;
  const hashes = hashDraftRows(input.rows, accountId);
  const valid = input.rows.filter(isImportable);

  const values: NewBankTransaction[] = valid.map((row) => ({
    userId,
    accountId,
    statementId,
    transactionDate: row.transactionDate!,
    description: row.description!,
    amount: row.amount!,
    type: row.type!,
    balanceAfter: row.balanceAfter,
    occurrenceIndex: row.occurrenceIndex,
    dedupeHash: hashes.get(row)!,
  }));
  const inserted = await store.insertTransactions(values);
  const byHash = new Map(values.map((value) => [value.dedupeHash, value]));
  const fresh = inserted.map((row) => ({
    id: row.id,
    ...byHash.get(row.dedupeHash)!,
  }));

  const result: PersistStatementResult = {
    inserted: fresh.length,
    skippedDuplicates: valid.length - fresh.length,
    skippedErrors: input.rows.length - valid.length,
    ruleTagged: 0,
    transferSuggestions: 0,
    invoiceSuggestions: 0,
  };
  if (fresh.length === 0) {
    return result;
  }

  const rules = await store.rules(userId);
  const tags = planRuleTags(fresh, rules);
  await store.insertRuleTags(tags);
  result.ruleTagged = tags.length;

  const dates = fresh.map((row) => row.transactionDate).sort();
  const from = dates[0];
  const to = dates[dates.length - 1];

  const transferPairs = matchInternalTransfers(
    await store.transferCandidates(
      userId,
      addDays(from, -TRANSFER_WINDOW_DAYS),
      addDays(to, TRANSFER_WINDOW_DAYS),
    ),
  );
  for (const pair of transferPairs) {
    await store.suggestTransfer(userId, pair);
  }
  result.transferSuggestions = transferPairs.length;

  // debits around the new dates (older ones too: an invoice synced after
  // their statement gets its chance here) against invoices one window wider
  const debits = await store.invoiceDebitCandidates(
    userId,
    addDays(from, -INVOICE_WINDOW_DAYS),
    addDays(to, INVOICE_WINDOW_DAYS),
  );
  if (debits.length > 0) {
    const invoices = await store.openInvoices(
      userId,
      addDays(from, -2 * INVOICE_WINDOW_DAYS),
      addDays(to, 2 * INVOICE_WINDOW_DAYS),
    );
    const links = matchInvoiceLinks(debits, invoices);
    for (const link of links) {
      await store.suggestInvoiceLink(userId, link);
    }
    result.invoiceSuggestions = links.length;
  }
  return result;
}
