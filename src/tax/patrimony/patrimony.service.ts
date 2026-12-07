import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { PaymentMethod } from '../../payment-methods/entities/payment-method.entity';
import { issueDateRange } from '../electronic-invoices/electronic-invoices.service';
import { TaxYearConfigService } from '../tax-year-config/tax-year-config.service';
import { TaxYearConfig } from '../tax-year-config/entities/tax-year-config.entity';
import {
  CreatePatrimonyItemInput,
  UpdatePatrimonyItemInput,
} from './dto/patrimony.dto';
import { PatrimonyItemFile } from './entities/patrimony-item-file.entity';
import {
  PatrimonyItem,
  PatrimonyItemCategory,
  PatrimonyItemKind,
  PatrimonyItemSource,
} from './entities/patrimony-item.entity';
import {
  PatrimonySnapshot,
  PatrimonySnapshotStatus,
} from './entities/patrimony-snapshot.entity';
import {
  AutoItemSpec,
  BalanceRow,
  closingBalance,
  InstallmentAt,
  loanPrincipalAt,
  PatrimonySummary,
  planAutoItems,
  summarizePatrimony,
} from './patrimony.calculator';

export interface UploadedSupportFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

export type PatrimonyFileInfo = Omit<PatrimonyItemFile, 'data' | 'item'>;

const FILE_INFO_COLUMNS = {
  id: true,
  itemId: true,
  filename: true,
  mimeType: true,
  sizeBytes: true,
  createdAt: true,
} as const;

export interface BankBalanceRow {
  id: string;
  account_id: string;
  name: string;
  amount: string;
  balance_after: string;
  day: string;
  is_card: boolean;
}

export interface LoanRow {
  id: string;
  name: string;
  status: string;
  sequence_number: number;
  principal_amount: string;
  interest_amount: string;
  charges_amount: string;
  paid_on: string | null;
}

export interface InvestmentRow {
  account_id: string;
  name: string;
  day: string;
  market_value_base: string;
  cash_base: string;
}

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Patrimony at Dec 31 of a fiscal year. AUTO items come from the app data
 * (last bank balance <= Dec 31 per COP account, outstanding loan principal,
 * latest COP portfolio snapshot per investment account) and only their
 * auto_value is refreshed by a preload; declared_value and MANUAL items
 * belong to the user and are never overwritten.
 */
@Injectable()
export class PatrimonyService {
  constructor(
    @InjectRepository(PatrimonySnapshot)
    private readonly snapshotsRepository: Repository<PatrimonySnapshot>,
    @InjectRepository(PatrimonyItem)
    private readonly itemsRepository: Repository<PatrimonyItem>,
    @InjectRepository(PatrimonyItemFile)
    private readonly filesRepository: Repository<PatrimonyItemFile>,
    @InjectRepository(PaymentMethod)
    private readonly accountsRepository: Repository<PaymentMethod>,
    private readonly taxYears: TaxYearConfigService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  findSnapshot(
    userId: string,
    fiscalYear: number,
  ): Promise<PatrimonySnapshot | null> {
    return this.snapshotsRepository.findOne({ where: { userId, fiscalYear } });
  }

  items(userId: string, snapshotId: string): Promise<PatrimonyItem[]> {
    return this.itemsRepository.find({
      where: { userId, snapshotId },
      order: { kind: 'ASC', category: 'ASC', createdAt: 'ASC', id: 'ASC' },
    });
  }

  async summary(
    userId: string,
    snapshot: PatrimonySnapshot,
  ): Promise<PatrimonySummary> {
    const config = await this.requireConfig(snapshot.fiscalYear);
    return summarizePatrimony(await this.items(userId, snapshot.id), config);
  }

  async preload(
    userId: string,
    fiscalYear: number,
  ): Promise<PatrimonySnapshot> {
    await this.requireConfig(fiscalYear);
    const asOf = asOfDate(fiscalYear);
    const computed = await this.collectAutoItems(userId, asOf);

    return this.dataSource.transaction(async (manager) => {
      const snapshot = await this.lockDraft(manager, userId, fiscalYear);
      const existing = await manager.find(PatrimonyItem, {
        where: { snapshotId: snapshot.id, source: PatrimonyItemSource.AUTO },
      });
      const withFiles = await this.itemsWithFiles(
        manager,
        existing.map((item) => item.id),
      );
      const plan = planAutoItems(
        existing.map((item) => ({
          id: item.id,
          sourceRef: item.sourceRef,
          declaredValue: item.declaredValue,
          hasFiles: withFiles.has(item.id),
        })),
        computed,
      );

      if (plan.inserts.length) {
        await manager.insert(
          PatrimonyItem,
          plan.inserts.map((spec) => ({
            snapshotId: snapshot.id,
            userId,
            source: PatrimonyItemSource.AUTO,
            declaredValue: null,
            notes: null,
            ...autoColumns(spec),
          })),
        );
      }
      for (const { id, spec } of plan.updates) {
        // computed columns only: declared_value and notes are the user's
        await manager.update(PatrimonyItem, { id }, autoColumns(spec));
      }
      if (plan.removals.length) {
        await manager.delete(PatrimonyItem, { id: In(plan.removals) });
      }
      if (plan.clears.length) {
        await manager.update(
          PatrimonyItem,
          { id: In(plan.clears) },
          { autoValue: null, autoAsOf: null },
        );
      }
      await manager.update(
        PatrimonySnapshot,
        { id: snapshot.id },
        { preloadedAt: new Date() },
      );
      return manager.findOneOrFail(PatrimonySnapshot, {
        where: { id: snapshot.id },
      });
    });
  }

  async createItem(
    userId: string,
    input: CreatePatrimonyItemInput,
  ): Promise<PatrimonyItem> {
    await this.requireConfig(input.fiscalYear);
    const description = requireText(input.description, 'description');
    const declaredValue = requireAmount(input.declaredValue);
    if (input.accountId) {
      await this.assertAccount(userId, input.accountId);
    }
    return this.dataSource.transaction(async (manager) => {
      const snapshot = await this.lockDraft(manager, userId, input.fiscalYear);
      const item = manager.create(PatrimonyItem, {
        snapshotId: snapshot.id,
        userId,
        kind: input.kind,
        category: input.category,
        source: PatrimonyItemSource.MANUAL,
        sourceRef: null,
        accountId: input.accountId ?? null,
        description,
        autoValue: null,
        autoAsOf: null,
        declaredValue,
        notes: input.notes?.trim() || null,
      });
      return manager.save(item);
    });
  }

  async updateItem(
    userId: string,
    id: string,
    input: UpdatePatrimonyItemInput,
  ): Promise<PatrimonyItem> {
    const item = await this.findOwnedItem(userId, id);
    await this.assertDraft(item.snapshotId);
    const changes: Partial<PatrimonyItem> = {};
    const structural =
      input.kind != null ||
      input.category != null ||
      input.description != null ||
      input.accountId !== undefined;
    if (structural && item.source !== PatrimonyItemSource.MANUAL) {
      throw new BadRequestException(
        'Only notes and the declared value of an automatic item can change',
      );
    }
    if (input.kind) changes.kind = input.kind;
    if (input.category) changes.category = input.category;
    if (input.description != null) {
      changes.description = requireText(input.description, 'description');
    }
    if (input.accountId !== undefined) {
      if (input.accountId) {
        await this.assertAccount(userId, input.accountId);
      }
      changes.accountId = input.accountId ?? null;
    }
    if (input.notes !== undefined) {
      changes.notes = input.notes?.trim() || null;
    }
    if (Object.keys(changes).length) {
      await this.itemsRepository.update({ id, userId }, changes);
    }
    return this.findOwnedItem(userId, id);
  }

  // null clears it on an AUTO item (back to auto_value); a MANUAL item has
  // nothing else, so it always needs one
  async setDeclaredValue(
    userId: string,
    id: string,
    declaredValue: number | null,
  ): Promise<PatrimonyItem> {
    const item = await this.findOwnedItem(userId, id);
    await this.assertDraft(item.snapshotId);
    if (declaredValue === null && item.source === PatrimonyItemSource.MANUAL) {
      throw new BadRequestException('A manual item needs a declared value');
    }
    await this.itemsRepository.update(
      { id, userId },
      {
        declaredValue:
          declaredValue === null ? null : requireAmount(declaredValue),
      },
    );
    return this.findOwnedItem(userId, id);
  }

  async removeItem(userId: string, id: string): Promise<boolean> {
    const item = await this.findOwnedItem(userId, id);
    await this.assertDraft(item.snapshotId);
    if (item.source !== PatrimonyItemSource.MANUAL) {
      throw new BadRequestException(
        'Automatic items are managed by the preload; clear its declared value instead',
      );
    }
    await this.itemsRepository.delete({ id, userId });
    return true;
  }

  async setStatus(
    userId: string,
    fiscalYear: number,
    status: PatrimonySnapshotStatus,
  ): Promise<PatrimonySnapshot> {
    const snapshot = await this.findSnapshot(userId, fiscalYear);
    if (!snapshot) {
      throw new NotFoundException(
        `There is no patrimony snapshot for ${fiscalYear}`,
      );
    }
    await this.snapshotsRepository.update({ id: snapshot.id }, { status });
    return { ...snapshot, status } as PatrimonySnapshot;
  }

  // ---- support files ----

  async fileInfos(
    itemIds: string[],
  ): Promise<Map<string, PatrimonyFileInfo[]>> {
    const byItem = new Map<string, PatrimonyFileInfo[]>();
    if (!itemIds.length) {
      return byItem;
    }
    const files = await this.filesRepository.find({
      where: { itemId: In(itemIds) },
      select: FILE_INFO_COLUMNS,
      order: { createdAt: 'ASC' },
    });
    for (const file of files) {
      byItem.set(file.itemId, [...(byItem.get(file.itemId) ?? []), file]);
    }
    return byItem;
  }

  async addFile(
    userId: string,
    itemId: string,
    file: UploadedSupportFile,
  ): Promise<PatrimonyFileInfo> {
    const item = await this.findOwnedItem(userId, itemId);
    await this.assertDraft(item.snapshotId);
    const saved = await this.filesRepository.save(
      this.filesRepository.create({
        itemId,
        filename: file.originalname || 'support.pdf',
        mimeType: 'application/pdf',
        sizeBytes: file.buffer.byteLength,
        data: file.buffer,
      }),
    );
    return {
      id: saved.id,
      itemId: saved.itemId,
      filename: saved.filename,
      mimeType: saved.mimeType,
      sizeBytes: saved.sizeBytes,
      createdAt: saved.createdAt,
    };
  }

  async findFile(userId: string, fileId: string): Promise<PatrimonyItemFile> {
    const file = await this.filesRepository
      .createQueryBuilder('file')
      .innerJoin(PatrimonyItem, 'item', 'item.id = file.item_id')
      .where('file.id = :fileId AND item.user_id = :userId', {
        fileId,
        userId,
      })
      .getOne();
    if (!file) {
      throw new NotFoundException(`Support file ${fileId} not found`);
    }
    return file;
  }

  async removeFile(userId: string, fileId: string): Promise<boolean> {
    const file = await this.findFile(userId, fileId);
    const item = await this.findOwnedItem(userId, file.itemId);
    await this.assertDraft(item.snapshotId);
    await this.filesRepository.delete({ id: file.id });
    return true;
  }

  // every support file (with content) of a year, for the zip export
  async filesOfYear(
    userId: string,
    fiscalYear: number,
  ): Promise<{ item: PatrimonyItem; file: PatrimonyItemFile }[]> {
    const snapshot = await this.findSnapshot(userId, fiscalYear);
    if (!snapshot) {
      return [];
    }
    const items = await this.items(userId, snapshot.id);
    if (!items.length) {
      return [];
    }
    const byId = new Map(items.map((item) => [item.id, item]));
    const files = await this.filesRepository.find({
      where: { itemId: In([...byId.keys()]) },
      order: { createdAt: 'ASC' },
    });
    return files.map((file) => ({ item: byId.get(file.itemId)!, file }));
  }

  // ---- auto items ----

  async collectAutoItems(
    userId: string,
    asOf: string,
  ): Promise<AutoItemSpec[]> {
    const [banks, loans, investments] = await Promise.all([
      this.dataSource.query<BankBalanceRow[]>(
        `WITH last_day AS (
           SELECT t.account_id, MAX(t.transaction_date) AS day
           FROM bank_transactions t
           WHERE t.user_id = $1 AND t.transaction_date <= $2
             AND t.balance_after IS NOT NULL
           GROUP BY t.account_id
         )
         SELECT t.id, t.account_id, pm.name, t.amount, t.balance_after,
                to_char(t.transaction_date, 'YYYY-MM-DD') AS day,
                COALESCE(s.product_type = 'credit_card', pm.type = 'credit') AS is_card
         FROM bank_transactions t
         JOIN last_day l ON l.account_id = t.account_id AND l.day = t.transaction_date
         JOIN payment_methods pm ON pm.id = t.account_id
         LEFT JOIN bank_statements s ON s.id = t.statement_id
         WHERE t.user_id = $1 AND t.balance_after IS NOT NULL
           AND pm.currency = 'COP'
         ORDER BY t.account_id, t.created_at, t.id`,
        [userId, asOf],
      ),
      this.dataSource.query<LoanRow[]>(
        `SELECT l.id, l.name, i.status, i.sequence_number, i.principal_amount,
                i.interest_amount, i.charges_amount,
                to_char(i.paid_on, 'YYYY-MM-DD') AS paid_on
         FROM loans l
         JOIN loan_installments i ON i.loan_id = l.id
         WHERE l.user_id = $1 AND l.disbursed_on <= $2 AND l.currency = 'COP'`,
        [userId, asOf],
      ),
      this.dataSource.query<InvestmentRow[]>(
        `SELECT DISTINCT ON (ps.account_id) ps.account_id, ia.name,
                to_char(ps.snapshot_on, 'YYYY-MM-DD') AS day,
                ps.market_value_base, ps.cash_base
         FROM portfolio_snapshots ps
         JOIN investment_accounts ia ON ia.id = ps.account_id
         WHERE ps.user_id = $1 AND ps.account_id IS NOT NULL
           AND ps.snapshot_on <= $2 AND ps.base_currency = 'COP'
         ORDER BY ps.account_id, ps.snapshot_on DESC`,
        [userId, asOf],
      ),
    ]);
    return [
      ...bankItems(banks),
      ...loanItems(loans, asOf),
      ...investmentItems(investments),
    ];
  }

  // ---- helpers ----

  private async requireConfig(fiscalYear: number): Promise<TaxYearConfig> {
    issueDateRange(fiscalYear);
    const config = await this.taxYears.findOne(fiscalYear);
    if (!config) {
      throw new BadRequestException(
        `Fiscal year ${fiscalYear} is not configured`,
      );
    }
    return config;
  }

  // creates the snapshot if missing and locks it; rejects a closed one
  private async lockDraft(
    manager: EntityManager,
    userId: string,
    fiscalYear: number,
  ): Promise<PatrimonySnapshot> {
    await manager
      .createQueryBuilder()
      .insert()
      .into(PatrimonySnapshot)
      .values({ userId, fiscalYear, asOf: asOfDate(fiscalYear) })
      .orIgnore()
      .execute();
    const snapshot = await manager.findOneOrFail(PatrimonySnapshot, {
      where: { userId, fiscalYear },
      lock: { mode: 'pessimistic_write' },
    });
    if (snapshot.status === PatrimonySnapshotStatus.CLOSED) {
      throw new BadRequestException(
        `The patrimony snapshot of ${fiscalYear} is closed`,
      );
    }
    return snapshot;
  }

  private async assertDraft(snapshotId: string): Promise<void> {
    const snapshot = await this.snapshotsRepository.findOne({
      where: { id: snapshotId },
    });
    if (snapshot?.status === PatrimonySnapshotStatus.CLOSED) {
      throw new BadRequestException(
        `The patrimony snapshot of ${snapshot.fiscalYear} is closed`,
      );
    }
  }

  private async itemsWithFiles(
    manager: EntityManager,
    itemIds: string[],
  ): Promise<Set<string>> {
    if (!itemIds.length) {
      return new Set();
    }
    const rows = await manager.find(PatrimonyItemFile, {
      where: { itemId: In(itemIds) },
      select: { id: true, itemId: true },
    });
    return new Set(rows.map((row) => row.itemId));
  }

  private async findOwnedItem(
    userId: string,
    id: string,
  ): Promise<PatrimonyItem> {
    const item = await this.itemsRepository.findOne({ where: { id, userId } });
    if (!item) {
      throw new NotFoundException(`Patrimony item ${id} not found`);
    }
    return item;
  }

  private async assertAccount(userId: string, accountId: string) {
    const exists = await this.accountsRepository.exists({
      where: { id: accountId, userId },
    });
    if (!exists) {
      throw new NotFoundException(`Account ${accountId} not found`);
    }
  }
}

export function asOfDate(fiscalYear: number): string {
  return `${fiscalYear}-12-31`;
}

function autoColumns(spec: AutoItemSpec): Partial<PatrimonyItem> {
  return {
    sourceRef: spec.sourceRef,
    kind: spec.kind as PatrimonyItemKind,
    category: spec.category as PatrimonyItemCategory,
    description: spec.description,
    accountId: spec.accountId,
    autoValue: spec.autoValue,
    autoAsOf: spec.autoAsOf,
  };
}

function requireText(value: string | undefined, field: string): string {
  const text = value?.trim();
  if (!text) {
    throw new BadRequestException(`${field} is required`);
  }
  return text;
}

function requireAmount(value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new BadRequestException('The value must be a number >= 0');
  }
  return round(value);
}

// last balance of each account; a card (or an overdrawn account) is a
// liability, stored as a positive amount
export function bankItems(rows: BankBalanceRow[]): AutoItemSpec[] {
  const byAccount = new Map<string, BankBalanceRow[]>();
  for (const row of rows) {
    byAccount.set(row.account_id, [
      ...(byAccount.get(row.account_id) ?? []),
      row,
    ]);
  }
  const items: AutoItemSpec[] = [];
  for (const [accountId, accountRows] of byAccount) {
    const balance = closingBalance(
      accountRows.map((row): BalanceRow => ({
        id: row.id,
        amount: Number(row.amount),
        balanceAfter: Number(row.balance_after),
      })),
    );
    if (balance === null) {
      continue;
    }
    const isCard = accountRows.some((row) => row.is_card);
    const liability = isCard || balance < 0;
    items.push({
      sourceRef: `bank_account:${accountId}`,
      kind: liability ? 'liability' : 'asset',
      category: isCard
        ? PatrimonyItemCategory.CREDIT_CARD
        : PatrimonyItemCategory.BANK_ACCOUNT,
      description: accountRows[0].name,
      accountId,
      autoValue: round(Math.abs(balance)),
      autoAsOf: accountRows[0].day,
    });
  }
  return items;
}

export function loanItems(rows: LoanRow[], asOf: string): AutoItemSpec[] {
  const byLoan = new Map<string, { name: string; rows: InstallmentAt[] }>();
  for (const row of rows) {
    const loan = byLoan.get(row.id) ?? { name: row.name, rows: [] };
    loan.rows.push({
      status: row.status,
      sequenceNumber: Number(row.sequence_number),
      principalAmount: Number(row.principal_amount),
      interestAmount: Number(row.interest_amount),
      chargesAmount: Number(row.charges_amount),
      paidOn: row.paid_on,
    });
    byLoan.set(row.id, loan);
  }
  const items: AutoItemSpec[] = [];
  for (const [loanId, loan] of byLoan) {
    const principal = loanPrincipalAt(loan.rows, asOf);
    if (principal <= 0) {
      continue;
    }
    items.push({
      sourceRef: `loan:${loanId}`,
      kind: 'liability',
      category: PatrimonyItemCategory.LOAN,
      description: loan.name,
      accountId: null,
      autoValue: round(principal),
      autoAsOf: asOf,
    });
  }
  return items;
}

// market value plus the broker cash of the last COP snapshot
export function investmentItems(rows: InvestmentRow[]): AutoItemSpec[] {
  return rows
    .map((row): AutoItemSpec => ({
      sourceRef: `investment:${row.account_id}`,
      kind: 'asset',
      category: PatrimonyItemCategory.INVESTMENT,
      description: row.name,
      accountId: null,
      autoValue: round(Number(row.market_value_base) + Number(row.cash_base)),
      autoAsOf: row.day,
    }))
    .filter((item) => item.autoValue > 0);
}
