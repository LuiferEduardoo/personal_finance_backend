import { MigrationInterface, QueryRunner } from 'typeorm';

// Bank statements as a fiscal mirror (never touches balances, expenses or
// incomes): uploaded statements, their movements (deduplicated per user by
// dedupe_hash), tax tag allocations and keyword rules, with the global
// default rules seeded. Also adds the FK electronic_invoices ->
// bank_transactions left pending by the electronic invoices migration.
export class BankStatements1792470000000 implements MigrationInterface {
  name = 'BankStatements1792470000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "bank_product_type" AS ENUM('checking', 'savings', 'credit_card', 'wallet')`,
    );
    await queryRunner.query(
      `CREATE TYPE "bank_statement_source" AS ENUM('csv', 'xlsx', 'pdf')`,
    );
    await queryRunner.query(
      `CREATE TYPE "bank_statement_status" AS ENUM('parsed', 'committed', 'discarded')`,
    );
    await queryRunner.query(
      `CREATE TYPE "bank_transaction_type" AS ENUM('credit', 'debit')`,
    );
    await queryRunner.query(
      `CREATE TYPE "bank_suggestion_status" AS ENUM('suggested', 'confirmed', 'rejected')`,
    );
    await queryRunner.query(
      `CREATE TYPE "tax_tag" AS ENUM('gmf_4x1000', 'pila_salud', 'pila_pension', 'pila_fsp', 'pension_voluntaria', 'afc_avc', 'intereses_vivienda', 'medicina_prepagada', 'intereses_icetex', 'donaciones', 'rendimientos_financieros', 'retencion_fuente')`,
    );
    await queryRunner.query(
      `CREATE TYPE "tax_tag_source" AS ENUM('rule', 'manual')`,
    );
    await queryRunner.query(
      `CREATE TABLE "bank_statements" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "account_id" uuid NOT NULL, "institution" text, "product_type" "bank_product_type" NOT NULL, "period_start" date, "period_end" date, "source" "bank_statement_source" NOT NULL, "file_name" text, "file_data" bytea, "file_mime_type" text, "parser_profile" text, "column_mapping" jsonb, "draft" jsonb, "status" "bank_statement_status" NOT NULL DEFAULT 'parsed', "stats" jsonb, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_bank_statements" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_bank_statements_user" ON "bank_statements" ("user_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE TABLE "bank_transactions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "account_id" uuid NOT NULL, "statement_id" uuid, "transaction_date" date NOT NULL, "description" text NOT NULL, "amount" numeric(14,2) NOT NULL, "type" "bank_transaction_type" NOT NULL, "balance_after" numeric(14,2), "occurrence_index" integer NOT NULL DEFAULT '0', "dedupe_hash" character(64) NOT NULL, "is_internal_transfer" boolean NOT NULL DEFAULT false, "internal_transfer_pair_id" uuid, "internal_transfer_status" "bank_suggestion_status", "linked_invoice_id" uuid, "invoice_link_status" "bank_suggestion_status", "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "bank_transactions_dedupe_unique" UNIQUE ("user_id", "dedupe_hash"), CONSTRAINT "bank_transactions_amount_check" CHECK ("amount" > 0), CONSTRAINT "PK_bank_transactions" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_bank_transactions_account_date" ON "bank_transactions" ("account_id", "transaction_date") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_bank_transactions_user_date" ON "bank_transactions" ("user_id", "transaction_date") `,
    );
    await queryRunner.query(
      `CREATE TABLE "tax_tag_rules" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid, "keyword" text NOT NULL, "tax_tag" "tax_tag" NOT NULL, "priority" integer NOT NULL DEFAULT '0', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_tax_tag_rules" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_tax_tag_rules_user" ON "tax_tag_rules" ("user_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "bank_transaction_tax_tags" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "transaction_id" uuid NOT NULL, "tax_tag" "tax_tag" NOT NULL, "amount" numeric(14,2) NOT NULL, "source" "tax_tag_source" NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "bank_transaction_tax_tags_amount_check" CHECK ("amount" > 0), CONSTRAINT "PK_bank_transaction_tax_tags" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_bank_transaction_tax_tags_transaction" ON "bank_transaction_tax_tags" ("transaction_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "bank_statements" ADD CONSTRAINT "FK_bank_statements_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "bank_statements" ADD CONSTRAINT "FK_bank_statements_account" FOREIGN KEY ("account_id") REFERENCES "payment_methods"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "bank_transactions" ADD CONSTRAINT "FK_bank_transactions_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "bank_transactions" ADD CONSTRAINT "FK_bank_transactions_account" FOREIGN KEY ("account_id") REFERENCES "payment_methods"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "bank_transactions" ADD CONSTRAINT "FK_bank_transactions_statement" FOREIGN KEY ("statement_id") REFERENCES "bank_statements"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "bank_transactions" ADD CONSTRAINT "FK_bank_transactions_transfer_pair" FOREIGN KEY ("internal_transfer_pair_id") REFERENCES "bank_transactions"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "bank_transactions" ADD CONSTRAINT "FK_bank_transactions_invoice" FOREIGN KEY ("linked_invoice_id") REFERENCES "electronic_invoices"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "electronic_invoices" ADD CONSTRAINT "FK_electronic_invoices_bank_transaction" FOREIGN KEY ("linked_bank_transaction_id") REFERENCES "bank_transactions"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "tax_tag_rules" ADD CONSTRAINT "FK_tax_tag_rules_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "bank_transaction_tax_tags" ADD CONSTRAINT "FK_bank_transaction_tax_tags_transaction" FOREIGN KEY ("transaction_id") REFERENCES "bank_transactions"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    // global default rules (user_id NULL, read-only for users); higher
    // priority wins when several keywords match one description
    await queryRunner.query(
      `INSERT INTO "tax_tag_rules" ("user_id", "keyword", "tax_tag", "priority") VALUES
        (NULL, 'GMF', 'gmf_4x1000', 100),
        (NULL, '4X1000', 'gmf_4x1000', 100),
        (NULL, 'GRAVAMEN', 'gmf_4x1000', 100),
        (NULL, 'RETENCION', 'retencion_fuente', 90),
        (NULL, 'RTE FTE', 'retencion_fuente', 90),
        (NULL, 'RENDIMIENTOS', 'rendimientos_financieros', 80),
        (NULL, 'PILA', 'pila_salud', 70),
        (NULL, 'SOI', 'pila_salud', 70),
        (NULL, 'MIPLANILLA', 'pila_salud', 70),
        (NULL, 'APORTES EN LINEA', 'pila_salud', 70)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bank_transaction_tax_tags" DROP CONSTRAINT "FK_bank_transaction_tax_tags_transaction"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tax_tag_rules" DROP CONSTRAINT "FK_tax_tag_rules_user"`,
    );
    await queryRunner.query(
      `ALTER TABLE "electronic_invoices" DROP CONSTRAINT "FK_electronic_invoices_bank_transaction"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bank_transactions" DROP CONSTRAINT "FK_bank_transactions_invoice"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bank_transactions" DROP CONSTRAINT "FK_bank_transactions_transfer_pair"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bank_transactions" DROP CONSTRAINT "FK_bank_transactions_statement"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bank_transactions" DROP CONSTRAINT "FK_bank_transactions_account"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bank_transactions" DROP CONSTRAINT "FK_bank_transactions_user"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bank_statements" DROP CONSTRAINT "FK_bank_statements_account"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bank_statements" DROP CONSTRAINT "FK_bank_statements_user"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_bank_transaction_tax_tags_transaction"`,
    );
    await queryRunner.query(`DROP TABLE "bank_transaction_tax_tags"`);
    await queryRunner.query(`DROP INDEX "public"."idx_tax_tag_rules_user"`);
    await queryRunner.query(`DROP TABLE "tax_tag_rules"`);
    await queryRunner.query(
      `DROP INDEX "public"."idx_bank_transactions_user_date"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_bank_transactions_account_date"`,
    );
    await queryRunner.query(`DROP TABLE "bank_transactions"`);
    await queryRunner.query(`DROP INDEX "public"."idx_bank_statements_user"`);
    await queryRunner.query(`DROP TABLE "bank_statements"`);
    await queryRunner.query(`DROP TYPE "tax_tag_source"`);
    await queryRunner.query(`DROP TYPE "tax_tag"`);
    await queryRunner.query(`DROP TYPE "bank_suggestion_status"`);
    await queryRunner.query(`DROP TYPE "bank_transaction_type"`);
    await queryRunner.query(`DROP TYPE "bank_statement_status"`);
    await queryRunner.query(`DROP TYPE "bank_statement_source"`);
    await queryRunner.query(`DROP TYPE "bank_product_type"`);
  }
}
