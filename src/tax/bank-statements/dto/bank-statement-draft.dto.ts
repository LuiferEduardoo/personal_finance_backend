import {
  BankProductType,
  BankStatementStats,
} from '../entities/bank-statement.entity';
import { BankTransactionType } from '../entities/bank-transaction.entity';

// One row of the review draft (REST, not GraphQL: same as the investments
// import). Amounts are positive; the direction is in type.
export interface BankTransactionDraft {
  rowNumber: number;
  transactionDate: string | null;
  description: string | null;
  amount: number | null;
  type: BankTransactionType | null;
  balanceAfter: number | null;
  occurrenceIndex: number;
  isDuplicate: boolean;
  errors: string[];
  raw: Record<string, unknown>;
}

export interface BankStatementDraft {
  statementId: string;
  fileName: string | null;
  accountId: string;
  productType: BankProductType;
  detectedProfile: string;
  confidence: number;
  columnMapping: Record<string, string>;
  headers: string[];
  sheetName: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  stats: BankStatementStats;
  rows: BankTransactionDraft[];
}

export interface BankStatementCommitResult {
  statementId: string;
  inserted: number;
  skippedDuplicates: number;
  skippedErrors: number;
  ruleTagged: number;
  transferSuggestions: number;
  invoiceSuggestions: number;
  alreadyCommitted: boolean;
}
