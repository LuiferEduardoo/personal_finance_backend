import { MigrationInterface, QueryRunner } from 'typeorm';

// Adds the tax threshold alerts (tax_threshold_near / tax_threshold_critical)
// to notification_type. Recreates the type the way TypeORM generates enum
// changes instead of ALTER TYPE ... ADD VALUE, which cannot be used inside the
// migration transaction on older PostgreSQL versions.
export class TaxThresholdNotifications1792471000000 implements MigrationInterface {
  name = 'TaxThresholdNotifications1792471000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "notification_type" RENAME TO "notification_type_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "notification_type" AS ENUM('budget_near', 'budget_exceeded', 'loan_installment_due', 'loan_installment_overdue', 'mail_message_failed', 'recurring_expenses_generated', 'tax_threshold_near', 'tax_threshold_critical')`,
    );
    await queryRunner.query(
      `ALTER TABLE "notifications" ALTER COLUMN "type" TYPE "notification_type" USING "type"::"text"::"notification_type"`,
    );
    await queryRunner.query(`DROP TYPE "notification_type_old"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // the old type cannot hold the new values
    await queryRunner.query(
      `DELETE FROM "notifications" WHERE "type" IN ('tax_threshold_near', 'tax_threshold_critical')`,
    );
    await queryRunner.query(
      `CREATE TYPE "notification_type_old" AS ENUM('budget_near', 'budget_exceeded', 'loan_installment_due', 'loan_installment_overdue', 'mail_message_failed', 'recurring_expenses_generated')`,
    );
    await queryRunner.query(
      `ALTER TABLE "notifications" ALTER COLUMN "type" TYPE "notification_type_old" USING "type"::"text"::"notification_type_old"`,
    );
    await queryRunner.query(`DROP TYPE "notification_type"`);
    await queryRunner.query(
      `ALTER TYPE "notification_type_old" RENAME TO "notification_type"`,
    );
  }
}
