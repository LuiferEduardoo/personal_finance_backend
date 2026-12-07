import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TaxYearConfigModule } from '../tax-year-config/tax-year-config.module';
import { ElectronicInvoiceStoreService } from './electronic-invoice-store.service';
import { ElectronicInvoiceFile } from './entities/electronic-invoice-file.entity';
import { ElectronicInvoice } from './entities/electronic-invoice.entity';

// Persistence of electronic invoices, without Gmail: MailModule imports it to
// record the invoices of configured senders, and TaxModule (which imports
// MailModule for the Gmail client) uses it for the fiscal scan.
@Module({
  imports: [
    TypeOrmModule.forFeature([ElectronicInvoice, ElectronicInvoiceFile]),
    TaxYearConfigModule,
  ],
  providers: [ElectronicInvoiceStoreService],
  exports: [ElectronicInvoiceStoreService, TypeOrmModule],
})
export class ElectronicInvoiceStoreModule {}
