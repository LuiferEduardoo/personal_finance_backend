import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TaxYearConfig } from './entities/tax-year-config.entity';
import { TaxYearConfigResolver } from './tax-year-config.resolver';
import { TaxYearConfigService } from './tax-year-config.service';

// Only depends on TypeORM, so the mail module can reach it (through the
// electronic invoice store) without an import cycle.
@Module({
  imports: [TypeOrmModule.forFeature([TaxYearConfig])],
  providers: [TaxYearConfigService, TaxYearConfigResolver],
  exports: [TaxYearConfigService],
})
export class TaxYearConfigModule {}
