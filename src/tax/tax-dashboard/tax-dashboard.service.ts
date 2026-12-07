import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TaxClassification } from '../electronic-invoices/entities/electronic-invoice.entity';
import { issueDateRange } from '../electronic-invoices/electronic-invoices.service';
import { TaxYearConfig } from '../tax-year-config/entities/tax-year-config.entity';
import { TaxYearConfigService } from '../tax-year-config/tax-year-config.service';
import {
  computeTaxDashboard,
  TaxDashboardAggregates,
  TaxDashboardResult,
} from './tax-dashboard.calculator';

// A movement is from a credit card when its statement says so; a movement
// without statement falls back to the account type.
const IS_CARD = `COALESCE(s.product_type = 'credit_card', pm.type = 'credit')`;

interface BankRow {
  consignaciones_total: string | null;
  consignaciones_internal: string | null;
  card_consumption: string | null;
  bank_debits: string | null;
}

/**
 * Thin SQL layer of the tax dashboard: one aggregate per source, all for the
 * calendar fiscal year [Jan 1, Jan 1 next year). Bank figures only use COP
 * accounts (the thresholds are in COP); the expenses ledger is converted with
 * its own exchange_rate. The arithmetic lives in computeTaxDashboard.
 */
@Injectable()
export class TaxDashboardService {
  constructor(
    private readonly taxYears: TaxYearConfigService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async dashboard(
    userId: string,
    fiscalYear: number,
  ): Promise<TaxDashboardResult> {
    const config = await this.requireConfig(fiscalYear);
    const aggregates = await this.aggregates(userId, fiscalYear);
    return computeTaxDashboard(fiscalYear, config, aggregates);
  }

  async requireConfig(fiscalYear: number): Promise<TaxYearConfig> {
    const config = await this.taxYears.findOne(fiscalYear);
    if (!config) {
      throw new BadRequestException(
        `Fiscal year ${fiscalYear} is not configured`,
      );
    }
    return config;
  }

  async aggregates(
    userId: string,
    fiscalYear: number,
  ): Promise<TaxDashboardAggregates> {
    const [from, to] = issueDateRange(fiscalYear);
    const [bank, expenses, invoices, tags] = await Promise.all([
      this.dataSource.query<BankRow[]>(
        `SELECT
           SUM(t.amount) FILTER (WHERE t.type = 'credit' AND NOT ${IS_CARD}) AS consignaciones_total,
           SUM(t.amount) FILTER (WHERE t.type = 'credit' AND NOT ${IS_CARD} AND t.is_internal_transfer) AS consignaciones_internal,
           SUM(t.amount) FILTER (WHERE t.type = 'debit' AND ${IS_CARD}) AS card_consumption,
           SUM(t.amount) FILTER (WHERE t.type = 'debit' AND NOT t.is_internal_transfer) AS bank_debits
         FROM bank_transactions t
         JOIN payment_methods pm ON pm.id = t.account_id
         LEFT JOIN bank_statements s ON s.id = t.statement_id
         WHERE t.user_id = $1
           AND t.transaction_date >= $2 AND t.transaction_date < $3
           AND pm.currency = 'COP'`,
        [userId, from, to],
      ),
      this.dataSource.query<{ total: string | null }[]>(
        `SELECT SUM(e.amount * e.exchange_rate) AS total
         FROM expenses e
         WHERE e.user_id = $1
           AND e.occurred_on >= $2 AND e.occurred_on < $3
           AND e.loan_id IS NULL`,
        [userId, from, to],
      ),
      // same rule as isEligibleFor1Percent
      this.dataSource.query<{ total: string | null; count: string }[]>(
        `SELECT SUM(i.total_amount) AS total, COUNT(*) AS count
         FROM electronic_invoices i
         WHERE i.user_id = $1
           AND i.issue_date >= $2 AND i.issue_date < $3
           AND i.is_electronic_payment IS TRUE
           AND i.tax_classification = $4
           AND i.currency = 'COP'`,
        [userId, from, to, TaxClassification.PERSONAL_1_PERCENT],
      ),
      this.dataSource.query<{ tax_tag: string; total: string }[]>(
        `SELECT a.tax_tag, SUM(a.amount) AS total
         FROM bank_transaction_tax_tags a
         JOIN bank_transactions t ON t.id = a.transaction_id
         WHERE t.user_id = $1
           AND t.transaction_date >= $2 AND t.transaction_date < $3
         GROUP BY a.tax_tag`,
        [userId, from, to],
      ),
    ]);
    const num = (value: string | null | undefined) => Number(value ?? 0) || 0;
    const row = bank[0];
    return {
      consignacionesTotal: num(row?.consignaciones_total),
      consignacionesInternal: num(row?.consignaciones_internal),
      creditCardConsumption: num(row?.card_consumption),
      bankDebits: num(row?.bank_debits),
      expensesLedger: num(expenses[0]?.total),
      eligibleInvoicesTotal: num(invoices[0]?.total),
      eligibleInvoicesCount: num(invoices[0]?.count),
      taxTagTotals: Object.fromEntries(
        tags.map((tag) => [tag.tax_tag, num(tag.total)]),
      ),
    };
  }

  // Users with any fiscal data in the year (daily alert evaluation).
  async usersWithData(fiscalYear: number): Promise<string[]> {
    const [from, to] = issueDateRange(fiscalYear);
    const rows = await this.dataSource.query<{ user_id: string }[]>(
      `SELECT user_id FROM bank_transactions WHERE transaction_date >= $1 AND transaction_date < $2
       UNION
       SELECT user_id FROM expenses WHERE occurred_on >= $1 AND occurred_on < $2
       UNION
       SELECT user_id FROM electronic_invoices WHERE issue_date >= $1 AND issue_date < $2`,
      [from, to],
    );
    return rows.map((row) => row.user_id);
  }
}
