import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, Repository } from 'typeorm';
import {
  ElectronicInvoice,
  PaymentSource,
} from '../electronic-invoices/entities/electronic-invoice.entity';
import { issueDateRange } from '../electronic-invoices/electronic-invoices.service';
import { validateAllocations } from './allocations';
import { BankTransactionsFilterInput } from './dto/bank-transactions-filter.input';
import { TaxTagAllocationInput } from './dto/tax-tag-allocation.input';
import { BankTransactionTaxTag } from './entities/bank-transaction-tax-tag.entity';
import {
  BankSuggestionStatus,
  BankTransaction,
} from './entities/bank-transaction.entity';
import { TaxTagSource } from './entities/tax-tag.enum';
import { TaxTagRule } from './entities/tax-tag-rule.entity';
import { planRuleTags } from './tax-tag-rules';

const MAX_PAGE = 200;

// Read side of the bank movements plus the user's decisions on them: manual
// tax tags and the confirmation of the automatic suggestions.
@Injectable()
export class BankTransactionsService {
  constructor(
    @InjectRepository(BankTransaction)
    private readonly transactionsRepository: Repository<BankTransaction>,
    @InjectRepository(BankTransactionTaxTag)
    private readonly tagsRepository: Repository<BankTransactionTaxTag>,
    private readonly dataSource: DataSource,
  ) {}

  findAll(
    userId: string,
    filter: BankTransactionsFilterInput = {},
  ): Promise<BankTransaction[]> {
    const query = this.transactionsRepository
      .createQueryBuilder('tx')
      .where('tx.user_id = :userId', { userId });

    if (filter.month != null && filter.fiscalYear == null) {
      throw new BadRequestException('month requires fiscalYear');
    }
    if (filter.fiscalYear != null) {
      const [from, to] = issueDateRange(filter.fiscalYear, filter.month);
      query.andWhere(
        'tx.transaction_date >= :from AND tx.transaction_date < :to',
        {
          from,
          to,
        },
      );
    }
    if (filter.accountId) {
      query.andWhere('tx.account_id = :accountId', {
        accountId: filter.accountId,
      });
    }
    if (filter.statementId) {
      query.andWhere('tx.statement_id = :statementId', {
        statementId: filter.statementId,
      });
    }
    if (filter.type) {
      query.andWhere('tx.type = :type', { type: filter.type });
    }
    if (filter.taxTag) {
      query.andWhere(
        'EXISTS (SELECT 1 FROM bank_transaction_tax_tags t WHERE t.transaction_id = tx.id AND t.tax_tag = :taxTag)',
        { taxTag: filter.taxTag },
      );
    }
    if (filter.untagged != null) {
      query.andWhere(
        `${filter.untagged ? 'NOT ' : ''}EXISTS (SELECT 1 FROM bank_transaction_tax_tags t WHERE t.transaction_id = tx.id)`,
      );
    }
    if (filter.internalTransferStatus) {
      query.andWhere('tx.internal_transfer_status = :transferStatus', {
        transferStatus: filter.internalTransferStatus,
      });
    }
    if (filter.invoiceLinkStatus) {
      query.andWhere('tx.invoice_link_status = :invoiceStatus', {
        invoiceStatus: filter.invoiceLinkStatus,
      });
    }

    return query
      .orderBy('tx.transaction_date', 'DESC')
      .addOrderBy('tx.created_at', 'DESC')
      .addOrderBy('tx.occurrence_index', 'ASC')
      .take(Math.min(Math.max(filter.limit ?? 50, 1), MAX_PAGE))
      .skip(Math.max(filter.offset ?? 0, 0))
      .getMany();
  }

  async tagsFor(
    transactionIds: string[],
  ): Promise<Map<string, BankTransactionTaxTag[]>> {
    const byTransaction = new Map<string, BankTransactionTaxTag[]>();
    if (transactionIds.length === 0) {
      return byTransaction;
    }
    const tags = await this.tagsRepository.find({
      where: { transactionId: In(transactionIds) },
      order: { amount: 'DESC' },
    });
    for (const tag of tags) {
      const list = byTransaction.get(tag.transactionId) ?? [];
      list.push(tag);
      byTransaction.set(tag.transactionId, list);
    }
    return byTransaction;
  }

  // Replaces ALL the tags of a movement with manual allocations. Rules never
  // overwrite a movement that has a manual tag. An empty list clears the
  // tags (and lets the rules tag it again on the next reapply).
  async setTaxTags(
    userId: string,
    transactionId: string,
    allocations: TaxTagAllocationInput[],
  ): Promise<BankTransaction> {
    return this.dataSource.transaction(async (manager) => {
      const transaction = await this.lockOwned(manager, transactionId, userId);
      validateAllocations(transaction.amount, allocations);
      await manager.delete(BankTransactionTaxTag, { transactionId });
      if (allocations.length > 0) {
        await manager.insert(
          BankTransactionTaxTag,
          allocations.map((allocation) => ({
            transactionId,
            taxTag: allocation.taxTag,
            amount: Math.round(allocation.amount * 100) / 100,
            source: TaxTagSource.MANUAL,
          })),
        );
      }
      return transaction;
    });
  }

  async confirmInternalTransfer(
    userId: string,
    transactionId: string,
  ): Promise<BankTransaction> {
    return this.setTransferStatus(
      userId,
      transactionId,
      BankSuggestionStatus.CONFIRMED,
    );
  }

  // A rejected pair is never suggested again; a confirmed one can be undone.
  async rejectInternalTransfer(
    userId: string,
    transactionId: string,
  ): Promise<BankTransaction> {
    return this.setTransferStatus(
      userId,
      transactionId,
      BankSuggestionStatus.REJECTED,
    );
  }

  private setTransferStatus(
    userId: string,
    transactionId: string,
    status: BankSuggestionStatus,
  ): Promise<BankTransaction> {
    return this.dataSource.transaction(async (manager) => {
      const transaction = await this.lockOwned(manager, transactionId, userId);
      const pairId = transaction.internalTransferPairId;
      if (!pairId || !transaction.internalTransferStatus) {
        throw new BadRequestException(
          'The movement has no internal transfer suggestion',
        );
      }
      if (transaction.internalTransferStatus === status) {
        return transaction;
      }
      if (
        status === BankSuggestionStatus.CONFIRMED &&
        transaction.internalTransferStatus !== BankSuggestionStatus.SUGGESTED
      ) {
        throw new BadRequestException(
          'Only a suggested transfer can be confirmed',
        );
      }
      await this.lockOwned(manager, pairId, userId);
      const changes = {
        internalTransferStatus: status,
        isInternalTransfer: status === BankSuggestionStatus.CONFIRMED,
      };
      await manager.update(
        BankTransaction,
        { id: In([transaction.id, pairId]), userId },
        changes,
      );
      return Object.assign(transaction, changes);
    });
  }

  // Confirms that the movement paid the suggested invoice: the invoice is
  // then known to be paid electronically, with the bank as evidence.
  async confirmInvoiceLink(
    userId: string,
    transactionId: string,
  ): Promise<BankTransaction> {
    return this.dataSource.transaction(async (manager) => {
      const transaction = await this.lockOwned(manager, transactionId, userId);
      if (transaction.invoiceLinkStatus === BankSuggestionStatus.CONFIRMED) {
        return transaction;
      }
      if (
        transaction.invoiceLinkStatus !== BankSuggestionStatus.SUGGESTED ||
        !transaction.linkedInvoiceId
      ) {
        throw new BadRequestException(
          'The movement has no invoice link suggestion',
        );
      }
      const invoice = await manager.findOne(ElectronicInvoice, {
        where: { id: transaction.linkedInvoiceId, userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!invoice) {
        throw new NotFoundException('The suggested invoice no longer exists');
      }
      if (
        invoice.linkedBankTransactionId &&
        invoice.linkedBankTransactionId !== transaction.id
      ) {
        throw new BadRequestException(
          'The invoice is already linked to another movement',
        );
      }
      await manager.update(
        ElectronicInvoice,
        { id: invoice.id, userId },
        {
          linkedBankTransactionId: transaction.id,
          isElectronicPayment: true,
          paymentSource: PaymentSource.BANK_MATCH,
        },
      );
      await manager.update(
        BankTransaction,
        { id: transaction.id, userId },
        { invoiceLinkStatus: BankSuggestionStatus.CONFIRMED },
      );
      transaction.invoiceLinkStatus = BankSuggestionStatus.CONFIRMED;
      return transaction;
    });
  }

  // Only a suggestion can be rejected; the pair is then never suggested
  // again and the invoice becomes available for other movements.
  async rejectInvoiceLink(
    userId: string,
    transactionId: string,
  ): Promise<BankTransaction> {
    return this.dataSource.transaction(async (manager) => {
      const transaction = await this.lockOwned(manager, transactionId, userId);
      if (transaction.invoiceLinkStatus === BankSuggestionStatus.REJECTED) {
        return transaction;
      }
      if (transaction.invoiceLinkStatus !== BankSuggestionStatus.SUGGESTED) {
        throw new BadRequestException(
          'Only a suggested invoice link can be rejected',
        );
      }
      await manager.update(
        BankTransaction,
        { id: transaction.id, userId },
        { invoiceLinkStatus: BankSuggestionStatus.REJECTED },
      );
      transaction.invoiceLinkStatus = BankSuggestionStatus.REJECTED;
      return transaction;
    });
  }

  // Re-runs the keyword rules over a fiscal year: rule tags are replaced,
  // movements with any manual tag are left alone. Returns how many movements
  // ended up tagged by a rule.
  async reapplyTaxTagRules(
    userId: string,
    fiscalYear: number,
  ): Promise<number> {
    const [from, to] = issueDateRange(fiscalYear);
    return this.dataSource.transaction(async (manager) => {
      const transactions = await manager
        .createQueryBuilder(BankTransaction, 'tx')
        .where('tx.user_id = :userId', { userId })
        .andWhere(
          'tx.transaction_date >= :from AND tx.transaction_date < :to',
          {
            from,
            to,
          },
        )
        .setLock('pessimistic_write')
        .getMany();
      if (transactions.length === 0) {
        return 0;
      }
      const ids = transactions.map((tx) => tx.id);
      const manualRows = await manager.find(BankTransactionTaxTag, {
        where: { transactionId: In(ids), source: TaxTagSource.MANUAL },
        select: { transactionId: true },
      });
      const manual = new Set(manualRows.map((row) => row.transactionId));
      const rules = await manager.find(TaxTagRule, {
        where: [{ userId }, { userId: IsNull() }],
      });

      await manager.delete(BankTransactionTaxTag, {
        transactionId: In(ids),
        source: TaxTagSource.RULE,
      });
      const planned = planRuleTags(transactions, rules, manual);
      if (planned.length > 0) {
        await manager.insert(
          BankTransactionTaxTag,
          planned.map((tag) => ({ ...tag, source: TaxTagSource.RULE })),
        );
      }
      return planned.length;
    });
  }

  private async lockOwned(
    manager: EntityManager,
    id: string,
    userId: string,
  ): Promise<BankTransaction> {
    const transaction = await manager.findOne(BankTransaction, {
      where: { id, userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!transaction) {
      throw new NotFoundException(`Bank movement ${id} not found`);
    }
    return transaction;
  }
}
