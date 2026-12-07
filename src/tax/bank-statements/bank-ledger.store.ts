import { EntityManager, IsNull } from 'typeorm';
import { toDateString } from '../../common/date';
import { ElectronicInvoice } from '../electronic-invoices/entities/electronic-invoice.entity';
import { BankTransactionTaxTag } from './entities/bank-transaction-tax-tag.entity';
import {
  BankSuggestionStatus,
  BankTransaction,
  BankTransactionType,
} from './entities/bank-transaction.entity';
import { TaxTagSource } from './entities/tax-tag.enum';
import { TaxTagRule } from './entities/tax-tag-rule.entity';
import {
  InvoiceCandidate,
  InvoiceDebitCandidate,
  InvoiceLink,
  TransferCandidate,
  TransferPair,
} from './matching';
import { PlannedTag, RuleLike } from './tax-tag-rules';

export interface NewBankTransaction {
  userId: string;
  accountId: string;
  statementId: string;
  transactionDate: string;
  description: string;
  amount: number;
  type: BankTransactionType;
  balanceAfter: number | null;
  occurrenceIndex: number;
  dedupeHash: string;
}

export interface InsertedBankTransaction {
  id: string;
  dedupeHash: string;
}

// What the statement commit needs from the database. Kept narrow so the
// commit (dedupe, rules, suggestions) is tested against an in-memory fake.
export interface BankLedgerStore {
  /** INSERT ... ON CONFLICT DO NOTHING; returns only the rows inserted */
  insertTransactions(
    rows: NewBankTransaction[],
  ): Promise<InsertedBankTransaction[]>;
  rules(userId: string): Promise<RuleLike[]>;
  insertRuleTags(tags: PlannedTag[]): Promise<void>;
  /** movements without any transfer status, locked */
  transferCandidates(
    userId: string,
    from: string,
    to: string,
  ): Promise<TransferCandidate[]>;
  suggestTransfer(userId: string, pair: TransferPair): Promise<void>;
  /** debits without an invoice link or link status, locked */
  invoiceDebitCandidates(
    userId: string,
    from: string,
    to: string,
  ): Promise<InvoiceDebitCandidate[]>;
  /** COP invoices not linked nor suggested to any movement */
  openInvoices(
    userId: string,
    from: string,
    to: string,
  ): Promise<InvoiceCandidate[]>;
  suggestInvoiceLink(userId: string, link: InvoiceLink): Promise<void>;
}

export class TypeOrmBankLedgerStore implements BankLedgerStore {
  constructor(private readonly manager: EntityManager) {}

  async insertTransactions(
    rows: NewBankTransaction[],
  ): Promise<InsertedBankTransaction[]> {
    if (rows.length === 0) {
      return [];
    }
    const result = await this.manager
      .createQueryBuilder()
      .insert()
      .into(BankTransaction)
      .values(rows)
      .orIgnore()
      .returning(['id', 'dedupe_hash'])
      .execute();
    const raw = (result.raw ?? []) as { id: string; dedupe_hash: string }[];
    return raw.map((row) => ({ id: row.id, dedupeHash: row.dedupe_hash }));
  }

  rules(userId: string): Promise<RuleLike[]> {
    return this.manager.find(TaxTagRule, {
      where: [{ userId }, { userId: IsNull() }],
    });
  }

  async insertRuleTags(tags: PlannedTag[]): Promise<void> {
    if (tags.length === 0) {
      return;
    }
    await this.manager.insert(
      BankTransactionTaxTag,
      tags.map((tag) => ({ ...tag, source: TaxTagSource.RULE })),
    );
  }

  async transferCandidates(
    userId: string,
    from: string,
    to: string,
  ): Promise<TransferCandidate[]> {
    const rows = await this.manager
      .createQueryBuilder(BankTransaction, 'tx')
      .where('tx.user_id = :userId', { userId })
      .andWhere('tx.internal_transfer_status IS NULL')
      .andWhere('tx.transaction_date BETWEEN :from AND :to', { from, to })
      .setLock('pessimistic_write')
      .getMany();
    return rows.map((row) => ({
      id: row.id,
      accountId: row.accountId,
      transactionDate: toDateString(row.transactionDate)!,
      amount: row.amount,
      type: row.type,
    }));
  }

  async suggestTransfer(userId: string, pair: TransferPair): Promise<void> {
    await this.manager.update(
      BankTransaction,
      { id: pair.debitId, userId },
      {
        internalTransferPairId: pair.creditId,
        internalTransferStatus: BankSuggestionStatus.SUGGESTED,
      },
    );
    await this.manager.update(
      BankTransaction,
      { id: pair.creditId, userId },
      {
        internalTransferPairId: pair.debitId,
        internalTransferStatus: BankSuggestionStatus.SUGGESTED,
      },
    );
  }

  async invoiceDebitCandidates(
    userId: string,
    from: string,
    to: string,
  ): Promise<InvoiceDebitCandidate[]> {
    const rows = await this.manager
      .createQueryBuilder(BankTransaction, 'tx')
      .where('tx.user_id = :userId', { userId })
      .andWhere('tx.type = :debit', { debit: BankTransactionType.DEBIT })
      .andWhere('tx.linked_invoice_id IS NULL')
      .andWhere('tx.invoice_link_status IS NULL')
      .andWhere('tx.transaction_date BETWEEN :from AND :to', { from, to })
      .setLock('pessimistic_write')
      .getMany();
    return rows.map((row) => ({
      id: row.id,
      transactionDate: toDateString(row.transactionDate)!,
      amount: row.amount,
    }));
  }

  async openInvoices(
    userId: string,
    from: string,
    to: string,
  ): Promise<InvoiceCandidate[]> {
    const rows = await this.manager
      .createQueryBuilder(ElectronicInvoice, 'invoice')
      .where('invoice.user_id = :userId', { userId })
      .andWhere("invoice.currency = 'COP'")
      .andWhere('invoice.linked_bank_transaction_id IS NULL')
      .andWhere('invoice.issue_date BETWEEN :from AND :to', { from, to })
      .andWhere(
        `NOT EXISTS (SELECT 1 FROM bank_transactions bt WHERE bt.linked_invoice_id = invoice.id AND bt.invoice_link_status IN (:...open))`,
        {
          open: [
            BankSuggestionStatus.SUGGESTED,
            BankSuggestionStatus.CONFIRMED,
          ],
        },
      )
      .getMany();
    return rows.map((row) => ({
      id: row.id,
      issueDate: toDateString(row.issueDate)!,
      totalAmount: row.totalAmount,
    }));
  }

  async suggestInvoiceLink(userId: string, link: InvoiceLink): Promise<void> {
    await this.manager.update(
      BankTransaction,
      { id: link.transactionId, userId },
      {
        linkedInvoiceId: link.invoiceId,
        invoiceLinkStatus: BankSuggestionStatus.SUGGESTED,
      },
    );
  }
}
