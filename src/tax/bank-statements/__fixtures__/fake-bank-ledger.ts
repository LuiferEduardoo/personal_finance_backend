import {
  BankLedgerStore,
  InsertedBankTransaction,
  NewBankTransaction,
} from '../bank-ledger.store';
import {
  BankSuggestionStatus,
  BankTransactionType,
} from '../entities/bank-transaction.entity';
import {
  InvoiceCandidate,
  InvoiceDebitCandidate,
  InvoiceLink,
  TransferCandidate,
  TransferPair,
} from '../matching';
import { PlannedTag, RuleLike } from '../tax-tag-rules';

export interface FakeBankRow extends NewBankTransaction {
  id: string;
  internalTransferPairId: string | null;
  internalTransferStatus: BankSuggestionStatus | null;
  linkedInvoiceId: string | null;
  invoiceLinkStatus: BankSuggestionStatus | null;
}

export interface FakeInvoice extends InvoiceCandidate {
  userId: string;
  linkedBankTransactionId: string | null;
}

// In-memory BankLedgerStore honouring the unique (user_id, dedupe_hash) key
// that makes statement commits idempotent.
export class FakeBankLedger implements BankLedgerStore {
  transactions: FakeBankRow[] = [];
  tags: PlannedTag[] = [];
  rulesList: RuleLike[] = [];
  invoices: FakeInvoice[] = [];
  private sequence = 0;

  insertTransactions(
    rows: NewBankTransaction[],
  ): Promise<InsertedBankTransaction[]> {
    const inserted: InsertedBankTransaction[] = [];
    for (const row of rows) {
      const exists = this.transactions.some(
        (tx) => tx.userId === row.userId && tx.dedupeHash === row.dedupeHash,
      );
      if (exists) {
        continue;
      }
      this.sequence += 1;
      const id = `tx-${this.sequence}`;
      this.transactions.push({
        ...row,
        id,
        internalTransferPairId: null,
        internalTransferStatus: null,
        linkedInvoiceId: null,
        invoiceLinkStatus: null,
      });
      inserted.push({ id, dedupeHash: row.dedupeHash });
    }
    return Promise.resolve(inserted);
  }

  rules(userId: string): Promise<RuleLike[]> {
    return Promise.resolve(
      this.rulesList.filter(
        (rule) => rule.userId === null || rule.userId === userId,
      ),
    );
  }

  insertRuleTags(tags: PlannedTag[]): Promise<void> {
    this.tags.push(...tags);
    return Promise.resolve();
  }

  transferCandidates(
    userId: string,
    from: string,
    to: string,
  ): Promise<TransferCandidate[]> {
    return Promise.resolve(
      this.transactions
        .filter(
          (tx) =>
            tx.userId === userId &&
            tx.internalTransferStatus === null &&
            tx.transactionDate >= from &&
            tx.transactionDate <= to,
        )
        .map((tx) => ({
          id: tx.id,
          accountId: tx.accountId,
          transactionDate: tx.transactionDate,
          amount: tx.amount,
          type: tx.type,
        })),
    );
  }

  suggestTransfer(_userId: string, pair: TransferPair): Promise<void> {
    const debit = this.byId(pair.debitId);
    const credit = this.byId(pair.creditId);
    debit.internalTransferPairId = credit.id;
    credit.internalTransferPairId = debit.id;
    debit.internalTransferStatus = BankSuggestionStatus.SUGGESTED;
    credit.internalTransferStatus = BankSuggestionStatus.SUGGESTED;
    return Promise.resolve();
  }

  invoiceDebitCandidates(
    userId: string,
    from: string,
    to: string,
  ): Promise<InvoiceDebitCandidate[]> {
    return Promise.resolve(
      this.transactions
        .filter(
          (tx) =>
            tx.userId === userId &&
            tx.type === BankTransactionType.DEBIT &&
            tx.linkedInvoiceId === null &&
            tx.invoiceLinkStatus === null &&
            tx.transactionDate >= from &&
            tx.transactionDate <= to,
        )
        .map((tx) => ({
          id: tx.id,
          transactionDate: tx.transactionDate,
          amount: tx.amount,
        })),
    );
  }

  openInvoices(
    userId: string,
    from: string,
    to: string,
  ): Promise<InvoiceCandidate[]> {
    return Promise.resolve(
      this.invoices.filter(
        (invoice) =>
          invoice.userId === userId &&
          invoice.linkedBankTransactionId === null &&
          invoice.issueDate >= from &&
          invoice.issueDate <= to &&
          !this.transactions.some(
            (tx) =>
              tx.linkedInvoiceId === invoice.id &&
              tx.invoiceLinkStatus !== BankSuggestionStatus.REJECTED,
          ),
      ),
    );
  }

  suggestInvoiceLink(_userId: string, link: InvoiceLink): Promise<void> {
    const tx = this.byId(link.transactionId);
    tx.linkedInvoiceId = link.invoiceId;
    tx.invoiceLinkStatus = BankSuggestionStatus.SUGGESTED;
    return Promise.resolve();
  }

  private byId(id: string): FakeBankRow {
    const tx = this.transactions.find((row) => row.id === id);
    if (!tx) {
      throw new Error(`unknown transaction ${id}`);
    }
    return tx;
  }
}
