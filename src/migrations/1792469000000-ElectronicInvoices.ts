import { MigrationInterface, QueryRunner } from 'typeorm';

// Fiscal mirror of DIAN electronic invoices (1% deduction), their support
// files (bytea) and the idempotency lock of the fiscal Gmail scan.
// linked_bank_transaction_id has no FK yet: bank_transactions arrives with the
// bank statements phase.
export class ElectronicInvoices1792469000000 implements MigrationInterface {
  name = 'ElectronicInvoices1792469000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "electronic_invoice_payment_source" AS ENUM('invoice', 'manual', 'bank_match')`,
    );
    await queryRunner.query(
      `CREATE TYPE "electronic_invoice_tax_classification" AS ENUM('personal_1_percent', 'business_deductible', 'non_deductible')`,
    );
    await queryRunner.query(
      `CREATE TYPE "electronic_invoice_file_kind" AS ENUM('xml', 'pdf')`,
    );
    await queryRunner.query(
      `CREATE TYPE "tax_mail_scan_status" AS ENUM('processing', 'recorded', 'duplicate', 'no_invoice', 'out_of_range', 'failed')`,
    );
    await queryRunner.query(
      `CREATE TABLE "electronic_invoices" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "cufe" text NOT NULL, "invoice_number" text NOT NULL, "issue_date" date NOT NULL, "issuer_nit" text, "issuer_name" text NOT NULL, "subtotal" numeric(14,2), "tax_iva" numeric(14,2) NOT NULL DEFAULT '0', "total_amount" numeric(14,2) NOT NULL, "currency" character(3) NOT NULL, "payment_means_code" text, "is_electronic_payment" boolean, "payment_source" "electronic_invoice_payment_source" NOT NULL DEFAULT 'invoice', "tax_classification" "electronic_invoice_tax_classification" NOT NULL DEFAULT 'personal_1_percent', "source_email_id" text, "mail_connection_id" uuid, "expense_id" uuid, "linked_bank_transaction_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "electronic_invoices_cufe_unique" UNIQUE ("user_id", "cufe"), CONSTRAINT "PK_electronic_invoices" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_electronic_invoices_user_date" ON "electronic_invoices" ("user_id", "issue_date") `,
    );
    await queryRunner.query(
      `CREATE TABLE "electronic_invoice_files" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "invoice_id" uuid NOT NULL, "kind" "electronic_invoice_file_kind" NOT NULL, "filename" text NOT NULL, "mime_type" text NOT NULL, "size_bytes" integer NOT NULL, "data" bytea NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_electronic_invoice_files" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_electronic_invoice_files_invoice" ON "electronic_invoice_files" ("invoice_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "tax_mail_scan_messages" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "connection_id" uuid NOT NULL, "gmail_message_id" text NOT NULL, "status" "tax_mail_scan_status" NOT NULL DEFAULT 'processing', "error" text, "invoices_recorded" integer NOT NULL DEFAULT '0', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "tax_mail_scan_messages_gmail_unique" UNIQUE ("connection_id", "gmail_message_id"), CONSTRAINT "PK_tax_mail_scan_messages" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "electronic_invoices" ADD CONSTRAINT "FK_electronic_invoices_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "electronic_invoices" ADD CONSTRAINT "FK_electronic_invoices_mail_connection" FOREIGN KEY ("mail_connection_id") REFERENCES "mail_connections"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "electronic_invoices" ADD CONSTRAINT "FK_electronic_invoices_expense" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "electronic_invoice_files" ADD CONSTRAINT "FK_electronic_invoice_files_invoice" FOREIGN KEY ("invoice_id") REFERENCES "electronic_invoices"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "tax_mail_scan_messages" ADD CONSTRAINT "FK_tax_mail_scan_messages_connection" FOREIGN KEY ("connection_id") REFERENCES "mail_connections"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tax_mail_scan_messages" DROP CONSTRAINT "FK_tax_mail_scan_messages_connection"`,
    );
    await queryRunner.query(
      `ALTER TABLE "electronic_invoice_files" DROP CONSTRAINT "FK_electronic_invoice_files_invoice"`,
    );
    await queryRunner.query(
      `ALTER TABLE "electronic_invoices" DROP CONSTRAINT "FK_electronic_invoices_expense"`,
    );
    await queryRunner.query(
      `ALTER TABLE "electronic_invoices" DROP CONSTRAINT "FK_electronic_invoices_mail_connection"`,
    );
    await queryRunner.query(
      `ALTER TABLE "electronic_invoices" DROP CONSTRAINT "FK_electronic_invoices_user"`,
    );
    await queryRunner.query(`DROP TABLE "tax_mail_scan_messages"`);
    await queryRunner.query(
      `DROP INDEX "public"."idx_electronic_invoice_files_invoice"`,
    );
    await queryRunner.query(`DROP TABLE "electronic_invoice_files"`);
    await queryRunner.query(
      `DROP INDEX "public"."idx_electronic_invoices_user_date"`,
    );
    await queryRunner.query(`DROP TABLE "electronic_invoices"`);
    await queryRunner.query(`DROP TYPE "tax_mail_scan_status"`);
    await queryRunner.query(`DROP TYPE "electronic_invoice_file_kind"`);
    await queryRunner.query(
      `DROP TYPE "electronic_invoice_tax_classification"`,
    );
    await queryRunner.query(`DROP TYPE "electronic_invoice_payment_source"`);
  }
}
