import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SpreadsheetParserService } from '../common/tabular-import/spreadsheet-parser.service';
import { MailModule } from '../mail/mail.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PaymentMethod } from '../payment-methods/entities/payment-method.entity';
import { BankPdfStatementService } from './bank-statements/bank-pdf-statement.service';
import { BankStatementsController } from './bank-statements/bank-statements.controller';
import { BankStatementsImportService } from './bank-statements/bank-statements-import.service';
import { BankStatementsResolver } from './bank-statements/bank-statements.resolver';
import { BankTransactionsResolver } from './bank-statements/bank-transactions.resolver';
import { BankTransactionsService } from './bank-statements/bank-transactions.service';
import { BankStatement } from './bank-statements/entities/bank-statement.entity';
import { BankTransactionTaxTag } from './bank-statements/entities/bank-transaction-tax-tag.entity';
import { BankTransaction } from './bank-statements/entities/bank-transaction.entity';
import { TaxTagRule } from './bank-statements/entities/tax-tag-rule.entity';
import { TaxTagRulesResolver } from './bank-statements/tax-tag-rules.resolver';
import { TaxTagRulesService } from './bank-statements/tax-tag-rules.service';
import { ElectronicInvoiceScanService } from './electronic-invoices/electronic-invoice-scan.service';
import { ElectronicInvoiceStoreModule } from './electronic-invoices/electronic-invoice-store.module';
import { ElectronicInvoicesController } from './electronic-invoices/electronic-invoices.controller';
import { ElectronicInvoicesCron } from './electronic-invoices/electronic-invoices.cron';
import { ElectronicInvoicesResolver } from './electronic-invoices/electronic-invoices.resolver';
import { ElectronicInvoicesService } from './electronic-invoices/electronic-invoices.service';
import { TaxMailScanMessage } from './electronic-invoices/entities/tax-mail-scan-message.entity';
import { TaxExportController } from './export/tax-export.controller';
import { TaxExportService } from './export/tax-export.service';
import { PatrimonyItemFile } from './patrimony/entities/patrimony-item-file.entity';
import { PatrimonyItem } from './patrimony/entities/patrimony-item.entity';
import { PatrimonySnapshot } from './patrimony/entities/patrimony-snapshot.entity';
import { PatrimonyController } from './patrimony/patrimony.controller';
import {
  PatrimonyItemResolver,
  PatrimonyResolver,
} from './patrimony/patrimony.resolver';
import { PatrimonyService } from './patrimony/patrimony.service';
import { TaxDashboardResolver } from './tax-dashboard/tax-dashboard.resolver';
import { TaxDashboardService } from './tax-dashboard/tax-dashboard.service';
import { TaxThresholdAlertsCron } from './tax-dashboard/tax-threshold-alerts.cron';
import { TaxThresholdAlertsService } from './tax-dashboard/tax-threshold-alerts.service';
import { TaxYearConfigModule } from './tax-year-config/tax-year-config.module';

// Colombian income tax return preparation. Imports MailModule for the Gmail
// client; MailModule only reaches the (TypeORM-only) store module, so there is
// no cycle.
@Module({
  imports: [
    TypeOrmModule.forFeature([
      TaxMailScanMessage,
      BankStatement,
      BankTransaction,
      BankTransactionTaxTag,
      TaxTagRule,
      PaymentMethod,
      PatrimonySnapshot,
      PatrimonyItem,
      PatrimonyItemFile,
    ]),
    TaxYearConfigModule,
    ElectronicInvoiceStoreModule,
    MailModule,
    NotificationsModule,
  ],
  providers: [
    ElectronicInvoicesService,
    ElectronicInvoiceScanService,
    ElectronicInvoicesResolver,
    ElectronicInvoicesCron,
    SpreadsheetParserService,
    BankPdfStatementService,
    BankStatementsImportService,
    BankTransactionsService,
    TaxTagRulesService,
    BankStatementsResolver,
    BankTransactionsResolver,
    TaxTagRulesResolver,
    TaxDashboardService,
    TaxThresholdAlertsService,
    TaxThresholdAlertsCron,
    TaxDashboardResolver,
    PatrimonyService,
    PatrimonyResolver,
    PatrimonyItemResolver,
    TaxExportService,
  ],
  controllers: [
    ElectronicInvoicesController,
    BankStatementsController,
    PatrimonyController,
    TaxExportController,
  ],
})
export class TaxModule {}
