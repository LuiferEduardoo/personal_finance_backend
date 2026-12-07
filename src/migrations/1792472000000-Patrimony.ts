import { MigrationInterface, QueryRunner } from 'typeorm';

// Patrimony at Dec 31 of a fiscal year: one snapshot per user and year, its
// assets/liabilities (auto items keyed by source_ref so a preload refreshes
// them instead of duplicating) and their support PDFs (bytea).
export class Patrimony1792472000000 implements MigrationInterface {
  name = 'Patrimony1792472000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "patrimony_snapshot_status" AS ENUM('draft', 'closed')`,
    );
    await queryRunner.query(
      `CREATE TYPE "patrimony_item_kind" AS ENUM('asset', 'liability')`,
    );
    await queryRunner.query(
      `CREATE TYPE "patrimony_item_category" AS ENUM('bank_account', 'credit_card', 'real_estate', 'vehicle', 'investment', 'cdt', 'third_party_debt', 'loan', 'other')`,
    );
    await queryRunner.query(
      `CREATE TYPE "patrimony_item_source" AS ENUM('auto', 'manual')`,
    );
    await queryRunner.query(
      `CREATE TABLE "patrimony_snapshots" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "fiscal_year" smallint NOT NULL, "as_of" date NOT NULL, "status" "patrimony_snapshot_status" NOT NULL DEFAULT 'draft', "preloaded_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "patrimony_snapshots_user_year_unique" UNIQUE ("user_id", "fiscal_year"), CONSTRAINT "PK_patrimony_snapshots" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "patrimony_items" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "snapshot_id" uuid NOT NULL, "user_id" uuid NOT NULL, "kind" "patrimony_item_kind" NOT NULL, "category" "patrimony_item_category" NOT NULL, "source" "patrimony_item_source" NOT NULL, "source_ref" text, "account_id" uuid, "description" text NOT NULL, "auto_value" numeric(16,2), "auto_as_of" date, "declared_value" numeric(16,2), "notes" text, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "patrimony_items_values_check" CHECK (("auto_value" IS NULL OR "auto_value" >= 0) AND ("declared_value" IS NULL OR "declared_value" >= 0)), CONSTRAINT "PK_patrimony_items" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_patrimony_items_snapshot" ON "patrimony_items" ("snapshot_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_patrimony_items_source_ref" ON "patrimony_items" ("snapshot_id", "source_ref") WHERE "source_ref" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE TABLE "patrimony_item_files" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "item_id" uuid NOT NULL, "filename" text NOT NULL, "mime_type" text NOT NULL, "size_bytes" integer NOT NULL, "data" bytea NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_patrimony_item_files" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_patrimony_item_files_item" ON "patrimony_item_files" ("item_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "patrimony_snapshots" ADD CONSTRAINT "FK_patrimony_snapshots_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "patrimony_items" ADD CONSTRAINT "FK_patrimony_items_snapshot" FOREIGN KEY ("snapshot_id") REFERENCES "patrimony_snapshots"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "patrimony_items" ADD CONSTRAINT "FK_patrimony_items_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "patrimony_items" ADD CONSTRAINT "FK_patrimony_items_account" FOREIGN KEY ("account_id") REFERENCES "payment_methods"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "patrimony_item_files" ADD CONSTRAINT "FK_patrimony_item_files_item" FOREIGN KEY ("item_id") REFERENCES "patrimony_items"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "patrimony_item_files" DROP CONSTRAINT "FK_patrimony_item_files_item"`,
    );
    await queryRunner.query(
      `ALTER TABLE "patrimony_items" DROP CONSTRAINT "FK_patrimony_items_account"`,
    );
    await queryRunner.query(
      `ALTER TABLE "patrimony_items" DROP CONSTRAINT "FK_patrimony_items_user"`,
    );
    await queryRunner.query(
      `ALTER TABLE "patrimony_items" DROP CONSTRAINT "FK_patrimony_items_snapshot"`,
    );
    await queryRunner.query(
      `ALTER TABLE "patrimony_snapshots" DROP CONSTRAINT "FK_patrimony_snapshots_user"`,
    );
    await queryRunner.query(`DROP INDEX "idx_patrimony_item_files_item"`);
    await queryRunner.query(`DROP TABLE "patrimony_item_files"`);
    await queryRunner.query(`DROP INDEX "uq_patrimony_items_source_ref"`);
    await queryRunner.query(`DROP INDEX "idx_patrimony_items_snapshot"`);
    await queryRunner.query(`DROP TABLE "patrimony_items"`);
    await queryRunner.query(`DROP TABLE "patrimony_snapshots"`);
    await queryRunner.query(`DROP TYPE "patrimony_item_source"`);
    await queryRunner.query(`DROP TYPE "patrimony_item_category"`);
    await queryRunner.query(`DROP TYPE "patrimony_item_kind"`);
    await queryRunner.query(`DROP TYPE "patrimony_snapshot_status"`);
  }
}
