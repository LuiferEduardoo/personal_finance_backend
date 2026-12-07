import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { SpreadsheetParserService } from '../../common/tabular-import/spreadsheet-parser.service';
import {
  PaymentMethod,
  PaymentMethodType,
} from '../../payment-methods/entities/payment-method.entity';
import { TaxThresholdAlertsService } from '../tax-dashboard/tax-threshold-alerts.service';
import { TypeOrmBankLedgerStore } from './bank-ledger.store';
import { BankPdfStatementService } from './bank-pdf-statement.service';
import { persistStatement } from './bank-statement-commit';
import {
  BankColumnMapping,
  GENERIC_BANK_PROFILE,
  buildBankRow,
  detectBankMapping,
  draftPeriod,
  hashDraftRows,
  summarizeDraft,
} from './bank-statement-parsing';
import {
  BankStatementCommitResult,
  BankStatementDraft,
  BankTransactionDraft,
} from './dto/bank-statement-draft.dto';
import {
  BankProductType,
  BankStatement,
  BankStatementSource,
  BankStatementStatus,
} from './entities/bank-statement.entity';
import {
  BankTransaction,
  BankTransactionType,
} from './entities/bank-transaction.entity';

const PDF_PROFILE = 'pdf-llm';

export interface UploadedStatementFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
}

export interface AnalyzeOptions {
  accountId: string;
  productType?: BankProductType;
  institution?: string;
}

// The account type decides the default product (and with it the sign
// convention of a single amount column); the user may override it.
export function defaultProductType(type: PaymentMethodType): BankProductType {
  switch (type) {
    case PaymentMethodType.CREDIT:
      return BankProductType.CREDIT_CARD;
    case PaymentMethodType.DIGITAL_WALLET:
      return BankProductType.WALLET;
    default:
      return BankProductType.SAVINGS;
  }
}

// Bank statement import: analyze -> (remap) -> commit | discard, the same
// shape as the investments import. Analyzing persists no movement; the
// statement row only archives the file and the draft. Never touches
// payment_methods.balance, expenses or incomes.
@Injectable()
export class BankStatementsImportService {
  constructor(
    @InjectRepository(BankStatement)
    private readonly statementsRepository: Repository<BankStatement>,
    @InjectRepository(BankTransaction)
    private readonly transactionsRepository: Repository<BankTransaction>,
    @InjectRepository(PaymentMethod)
    private readonly accountsRepository: Repository<PaymentMethod>,
    private readonly parser: SpreadsheetParserService,
    private readonly pdfService: BankPdfStatementService,
    private readonly dataSource: DataSource,
    @Optional()
    private readonly thresholdAlerts?: TaxThresholdAlertsService,
  ) {}

  async analyze(
    userId: string,
    file: UploadedStatementFile,
    options: AnalyzeOptions,
  ): Promise<BankStatementDraft> {
    const account = await this.ownedAccount(options.accountId, userId);
    const productType = options.productType ?? defaultProductType(account.type);

    if (
      /\.pdf$/i.test(file.originalname) ||
      file.mimetype === 'application/pdf'
    ) {
      const extracted = await this.pdfService.extractTransactions(
        file.buffer,
        productType,
      );
      return this.saveDraft(userId, {
        accountId: account.id,
        productType,
        institution: options.institution ?? extracted.institution,
        source: BankStatementSource.PDF,
        file,
        // a PDF has no columns to remap, so the file is not kept
        keepFile: false,
        profile: PDF_PROFILE,
        confidence: 0,
        mapping: {},
        headers: [],
        sheetName: null,
        rows: extracted.rows,
      });
    }

    const table = await this.parser.parse(
      file.buffer,
      file.originalname,
      file.mimetype,
    );
    const detection = detectBankMapping(table.headers);
    const rows = table.rows.map((raw, index) =>
      buildBankRow(raw, index + 1, detection.mapping, productType),
    );
    return this.saveDraft(userId, {
      accountId: account.id,
      productType,
      institution: options.institution ?? null,
      source: /\.xlsx?$/i.test(file.originalname)
        ? BankStatementSource.XLSX
        : BankStatementSource.CSV,
      file,
      keepFile: true,
      profile: GENERIC_BANK_PROFILE,
      confidence: detection.confidence,
      mapping: detection.mapping as Record<string, string>,
      headers: table.headers,
      sheetName: table.sheetName,
      rows,
    });
  }

  // Re-parses the archived file with a corrected column mapping, without
  // uploading it again.
  async remap(
    userId: string,
    statementId: string,
    columnMapping: Record<string, string>,
  ): Promise<BankStatementDraft> {
    const statement = await this.findStatement(statementId, userId);
    this.assertOpen(statement);
    if (!statement.fileData) {
      throw new BadRequestException(
        'The statement does not keep the original file; upload it again',
      );
    }
    const table = await this.parser.parse(
      statement.fileData,
      statement.fileName ?? 'statement.csv',
      statement.fileMimeType ?? 'text/csv',
    );
    const unknown = Object.values(columnMapping).filter(
      (header) => !table.headers.includes(header),
    );
    if (unknown.length > 0) {
      throw new BadRequestException(`Unknown columns: ${unknown.join(', ')}`);
    }
    const rows = table.rows.map((raw, index) =>
      buildBankRow(
        raw,
        index + 1,
        columnMapping as BankColumnMapping,
        statement.productType,
      ),
    );
    await this.markDuplicates(userId, statement.accountId, rows);
    const stats = summarizeDraft(rows);
    const [periodStart, periodEnd] = draftPeriod(rows);

    statement.columnMapping = columnMapping;
    statement.draft = rows;
    statement.stats = stats;
    statement.periodStart = periodStart;
    statement.periodEnd = periodEnd;
    await this.statementsRepository.save(statement);

    return {
      statementId: statement.id,
      fileName: statement.fileName,
      accountId: statement.accountId,
      productType: statement.productType,
      detectedProfile: statement.parserProfile ?? GENERIC_BANK_PROFILE,
      confidence: 1,
      columnMapping,
      headers: table.headers,
      sheetName: table.sheetName,
      periodStart,
      periodEnd,
      stats,
      rows,
    };
  }

  // Idempotent: committing twice returns what already happened, and rows an
  // overlapping statement already brought are skipped by the unique hash.
  async commit(
    userId: string,
    statementId: string,
    rows?: BankTransactionDraft[],
  ): Promise<BankStatementCommitResult> {
    const statement = await this.findStatement(statementId, userId);
    if (statement.status === BankStatementStatus.COMMITTED) {
      return {
        statementId: statement.id,
        inserted: statement.stats?.inserted ?? 0,
        skippedDuplicates: statement.stats?.duplicates ?? 0,
        skippedErrors: statement.stats?.withErrors ?? 0,
        ruleTagged: statement.stats?.ruleTagged ?? 0,
        transferSuggestions: statement.stats?.transferSuggestions ?? 0,
        invoiceSuggestions: statement.stats?.invoiceSuggestions ?? 0,
        alreadyCommitted: true,
      };
    }
    this.assertOpen(statement);
    const draft = sanitizeRows(
      rows ?? (statement.draft as BankTransactionDraft[] | null) ?? [],
    );

    const result = await this.dataSource.transaction(async (manager) => {
      // the statement row is locked so two concurrent commits serialize and
      // the second one sees COMMITTED
      const locked = await manager.findOne(BankStatement, {
        where: { id: statement.id, userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked || locked.status !== BankStatementStatus.PARSED) {
        return null;
      }
      const persisted = await persistStatement(
        new TypeOrmBankLedgerStore(manager),
        {
          userId,
          accountId: statement.accountId,
          statementId: statement.id,
          rows: draft,
        },
      );
      const [periodStart, periodEnd] = draftPeriod(draft);
      await manager.update(
        BankStatement,
        { id: statement.id },
        {
          status: BankStatementStatus.COMMITTED,
          // the file is not needed once committed
          fileData: null,
          periodStart: statement.periodStart ?? periodStart,
          periodEnd: statement.periodEnd ?? periodEnd,
          stats: {
            totalRows: draft.length,
            importable: persisted.inserted,
            duplicates: persisted.skippedDuplicates,
            withErrors: persisted.skippedErrors,
            inserted: persisted.inserted,
            ruleTagged: persisted.ruleTagged,
            transferSuggestions: persisted.transferSuggestions,
            invoiceSuggestions: persisted.invoiceSuggestions,
          },
        },
      );
      return persisted;
    });

    if (!result) {
      // lost the race against another commit/discard: report its outcome
      return this.commit(userId, statementId);
    }
    // after the commit, in background: never breaks the import
    this.thresholdAlerts?.schedule(userId, draftYears(draft));
    return { statementId: statement.id, ...result, alreadyCommitted: false };
  }

  async discard(userId: string, statementId: string): Promise<boolean> {
    const statement = await this.findStatement(statementId, userId);
    if (statement.status === BankStatementStatus.COMMITTED) {
      throw new BadRequestException(
        'The statement is already committed and cannot be discarded',
      );
    }
    statement.status = BankStatementStatus.DISCARDED;
    statement.fileData = null;
    statement.draft = null;
    await this.statementsRepository.save(statement);
    return true;
  }

  findStatements(
    userId: string,
    filter: { fiscalYear?: number; accountId?: string } = {},
    limit = 50,
  ): Promise<BankStatement[]> {
    const query = this.statementsRepository
      .createQueryBuilder('statement')
      .where('statement.user_id = :userId', { userId });
    if (filter.accountId) {
      query.andWhere('statement.account_id = :accountId', {
        accountId: filter.accountId,
      });
    }
    if (filter.fiscalYear != null) {
      // statements overlapping the year
      query.andWhere(
        'statement.period_start <= :end AND statement.period_end >= :start',
        {
          start: `${filter.fiscalYear}-01-01`,
          end: `${filter.fiscalYear}-12-31`,
        },
      );
    }
    return query
      .orderBy('statement.created_at', 'DESC')
      .take(Math.min(Math.max(limit, 1), 200))
      .getMany();
  }

  async findStatement(
    statementId: string,
    userId: string,
  ): Promise<BankStatement> {
    const statement = await this.statementsRepository.findOne({
      where: { id: statementId, userId },
    });
    if (!statement) {
      throw new NotFoundException(`Bank statement ${statementId} not found`);
    }
    return statement;
  }

  async statementDraft(
    userId: string,
    statementId: string,
  ): Promise<BankTransactionDraft[]> {
    const statement = await this.findStatement(statementId, userId);
    return (statement.draft as BankTransactionDraft[] | null) ?? [];
  }

  private assertOpen(statement: BankStatement): void {
    if (statement.status === BankStatementStatus.DISCARDED) {
      throw new BadRequestException('The statement was discarded');
    }
    if (statement.status === BankStatementStatus.COMMITTED) {
      throw new BadRequestException('The statement is already committed');
    }
  }

  private async ownedAccount(
    accountId: string,
    userId: string,
  ): Promise<PaymentMethod> {
    const account = await this.accountsRepository.findOne({
      where: { id: accountId, userId },
    });
    if (!account) {
      throw new NotFoundException(`Account ${accountId} not found`);
    }
    return account;
  }

  // Marks in the draft the rows an earlier statement already brought, so the
  // user sees what will be skipped BEFORE committing.
  private async markDuplicates(
    userId: string,
    accountId: string,
    rows: BankTransactionDraft[],
  ): Promise<void> {
    const hashes = hashDraftRows(rows, accountId);
    if (hashes.size === 0) {
      return;
    }
    const existing = await this.transactionsRepository.find({
      where: { userId, dedupeHash: In([...new Set(hashes.values())]) },
      select: { id: true, dedupeHash: true },
    });
    const known = new Set(existing.map((row) => row.dedupeHash));
    for (const [row, hash] of hashes) {
      row.isDuplicate = known.has(hash);
    }
  }

  private async saveDraft(
    userId: string,
    input: {
      accountId: string;
      productType: BankProductType;
      institution: string | null;
      source: BankStatementSource;
      file: UploadedStatementFile;
      keepFile: boolean;
      profile: string;
      confidence: number;
      mapping: Record<string, string>;
      headers: string[];
      sheetName: string | null;
      rows: BankTransactionDraft[];
    },
  ): Promise<BankStatementDraft> {
    await this.markDuplicates(userId, input.accountId, input.rows);
    const stats = summarizeDraft(input.rows);
    const [periodStart, periodEnd] = draftPeriod(input.rows);

    const statement = await this.statementsRepository.save(
      this.statementsRepository.create({
        userId,
        accountId: input.accountId,
        institution: input.institution?.trim() || null,
        productType: input.productType,
        periodStart,
        periodEnd,
        source: input.source,
        fileName: input.file.originalname,
        fileData: input.keepFile ? input.file.buffer : null,
        fileMimeType: input.file.mimetype,
        parserProfile: input.profile,
        columnMapping: input.keepFile ? input.mapping : null,
        draft: input.rows,
        status: BankStatementStatus.PARSED,
        stats,
      }),
    );

    return {
      statementId: statement.id,
      fileName: input.file.originalname,
      accountId: input.accountId,
      productType: input.productType,
      detectedProfile: input.profile,
      confidence: input.confidence,
      columnMapping: input.mapping,
      headers: input.headers,
      sheetName: input.sheetName,
      periodStart,
      periodEnd,
      stats,
      rows: input.rows,
    };
  }
}

// Rows sent back by the client are re-validated: only the fields the draft
// owns are kept, with their types checked. persistStatement then recomputes
// hashes and occurrence indexes.
export function sanitizeRows(rows: unknown[]): BankTransactionDraft[] {
  if (!Array.isArray(rows)) {
    throw new BadRequestException('rows must be an array');
  }
  return rows.map((value, index) => {
    const row = (value ?? {}) as Partial<BankTransactionDraft>;
    const errors = Array.isArray(row.errors)
      ? row.errors.filter((error): error is string => typeof error === 'string')
      : [];
    const date =
      typeof row.transactionDate === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(row.transactionDate)
        ? row.transactionDate
        : null;
    const description =
      typeof row.description === 'string' && row.description.trim()
        ? row.description.replace(/\s+/g, ' ').trim()
        : null;
    const amount =
      typeof row.amount === 'number' &&
      Number.isFinite(row.amount) &&
      row.amount > 0
        ? Math.round(row.amount * 100) / 100
        : null;
    const type = Object.values(BankTransactionType).find(
      (value) => value === row.type,
    );
    const balance =
      typeof row.balanceAfter === 'number' && Number.isFinite(row.balanceAfter)
        ? row.balanceAfter
        : null;
    return {
      rowNumber: typeof row.rowNumber === 'number' ? row.rowNumber : index + 1,
      transactionDate: date,
      description,
      amount,
      type: type ?? null,
      balanceAfter: balance,
      occurrenceIndex: 0,
      isDuplicate: false,
      errors,
      raw: (row.raw && typeof row.raw === 'object' ? row.raw : {}) as Record<
        string,
        unknown
      >,
    };
  });
}

// fiscal years touched by the dated rows of a draft
function draftYears(rows: BankTransactionDraft[]): number[] {
  const years = new Set<number>();
  for (const row of rows) {
    const year = Number(row.transactionDate?.slice(0, 4));
    if (Number.isInteger(year) && year > 0) {
      years.add(year);
    }
  }
  return [...years];
}
