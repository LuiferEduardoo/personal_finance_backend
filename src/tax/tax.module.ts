import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MailModule } from '../mail/mail.module';
import { ElectronicInvoiceScanService } from './electronic-invoices/electronic-invoice-scan.service';
import { ElectronicInvoiceStoreModule } from './electronic-invoices/electronic-invoice-store.module';
import { ElectronicInvoicesController } from './electronic-invoices/electronic-invoices.controller';
import { ElectronicInvoicesCron } from './electronic-invoices/electronic-invoices.cron';
import { ElectronicInvoicesResolver } from './electronic-invoices/electronic-invoices.resolver';
import { ElectronicInvoicesService } from './electronic-invoices/electronic-invoices.service';
import { TaxMailScanMessage } from './electronic-invoices/entities/tax-mail-scan-message.entity';
import { TaxYearConfigModule } from './tax-year-config/tax-year-config.module';

// Colombian income tax return preparation. Imports MailModule for the Gmail
// client; MailModule only reaches the (TypeORM-only) store module, so there is
// no cycle.
@Module({
  imports: [
    TypeOrmModule.forFeature([TaxMailScanMessage]),
    TaxYearConfigModule,
    ElectronicInvoiceStoreModule,
    MailModule,
  ],
  providers: [
    ElectronicInvoicesService,
    ElectronicInvoiceScanService,
    ElectronicInvoicesResolver,
    ElectronicInvoicesCron,
  ],
  controllers: [ElectronicInvoicesController],
})
export class TaxModule {}
