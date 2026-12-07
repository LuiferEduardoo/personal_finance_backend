import { MigrationInterface, QueryRunner } from 'typeorm';

// Tax parameters per fiscal year (global, no user_id). The 2027 row starts
// with uvt NULL on purpose: no legal value is hardcoded; TaxYearConfigService
// fills it from TAX_UVT_2027 on startup once DIAN publishes it.
export class TaxYearConfig1792468000000 implements MigrationInterface {
  name = 'TaxYearConfig1792468000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "tax_year_config" ("fiscal_year" smallint NOT NULL, "uvt" numeric(12,2), "declaration_threshold_uvt" numeric(12,2) NOT NULL DEFAULT '1400', "patrimony_threshold_uvt" numeric(12,2) NOT NULL DEFAULT '4500', "invoice_deduction_rate" numeric(6,4) NOT NULL DEFAULT '0.01', "invoice_deduction_cap_uvt" numeric(12,2) NOT NULL DEFAULT '240', "gmf_deductible_rate" numeric(6,4) NOT NULL DEFAULT '0.5', "alert_levels" integer array NOT NULL DEFAULT '{70,90}', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "tax_year_config_uvt_check" CHECK ("uvt" IS NULL OR "uvt" > 0), CONSTRAINT "PK_tax_year_config" PRIMARY KEY ("fiscal_year"))`,
    );
    await queryRunner.query(
      `INSERT INTO "tax_year_config" ("fiscal_year", "uvt", "declaration_threshold_uvt", "patrimony_threshold_uvt", "invoice_deduction_rate", "invoice_deduction_cap_uvt", "gmf_deductible_rate", "alert_levels") VALUES (2027, NULL, 1400, 4500, 0.01, 240, 0.5, '{70,90}')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "tax_year_config"`);
  }
}
