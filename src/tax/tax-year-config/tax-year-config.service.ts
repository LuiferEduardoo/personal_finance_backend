import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TaxYearConfig } from './entities/tax-year-config.entity';

const UVT_ENV = /^TAX_UVT_(\d{4})$/;

export interface UvtSetting {
  fiscalYear: number;
  uvt: number;
}

/**
 * Reads every TAX_UVT_<YEAR> variable. Invalid values (empty, not a positive
 * number) are skipped and reported, never guessed.
 */
export function parseUvtEnv(env: NodeJS.ProcessEnv): {
  settings: UvtSetting[];
  invalid: string[];
} {
  const settings: UvtSetting[] = [];
  const invalid: string[] = [];
  for (const [key, raw] of Object.entries(env)) {
    const match = UVT_ENV.exec(key);
    if (!match || raw === undefined || raw.trim() === '') {
      continue;
    }
    const uvt = Number(raw.trim());
    if (!Number.isFinite(uvt) || uvt <= 0) {
      invalid.push(key);
      continue;
    }
    settings.push({ fiscalYear: Number(match[1]), uvt });
  }
  settings.sort((a, b) => a.fiscalYear - b.fiscalYear);
  return { settings, invalid };
}

/** `YYYY-01-01` of the earliest configured fiscal year. */
export function fiscalFloor(earliestFiscalYear: number): string {
  return `${String(earliestFiscalYear).padStart(4, '0')}-01-01`;
}

@Injectable()
export class TaxYearConfigService implements OnModuleInit {
  private readonly logger = new Logger(TaxYearConfigService.name);

  constructor(
    @InjectRepository(TaxYearConfig)
    private readonly configRepository: Repository<TaxYearConfig>,
  ) {}

  // Never throws: a missing table (migrations pending) or a bad value must not
  // keep the API from starting. Without UVT the tax module still works in COP.
  async onModuleInit(): Promise<void> {
    try {
      await this.applyUvtFromEnv(process.env);
    } catch (error) {
      this.logger.error(
        `Could not apply TAX_UVT_<YEAR> settings: ${(error as Error).message}`,
      );
    }
  }

  async applyUvtFromEnv(env: NodeJS.ProcessEnv): Promise<UvtSetting[]> {
    const { settings, invalid } = parseUvtEnv(env);
    for (const key of invalid) {
      this.logger.warn(`${key} is not a positive number; ignored`);
    }
    for (const setting of settings) {
      // a year without a row gets the default thresholds of the table
      await this.configRepository
        .createQueryBuilder()
        .insert()
        .into(TaxYearConfig)
        .values({ fiscalYear: setting.fiscalYear, uvt: setting.uvt })
        .orUpdate(['uvt'], ['fiscal_year'])
        .execute();
    }
    return settings;
  }

  findOne(fiscalYear: number): Promise<TaxYearConfig | null> {
    return this.configRepository.findOne({ where: { fiscalYear } });
  }

  // The fiscal bookkeeping starts on Jan 1 of this year; null = none configured.
  async earliestFiscalYear(): Promise<number | null> {
    const row = await this.configRepository
      .createQueryBuilder('config')
      .select('MIN(config.fiscal_year)', 'min')
      .getRawOne<{ min: number | string | null }>();
    return row?.min === null || row?.min === undefined ? null : Number(row.min);
  }
}
