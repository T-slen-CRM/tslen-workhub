import { MigrationInterface, QueryRunner } from 'typeorm';

// The API token a change was made through, so history can show
// "<token name> (for <owner>)". Older rows stay null: the owner's own change.
export class AddAuditLogApiToken1796300000000 implements MigrationInterface {
    name = 'AddAuditLogApiToken1796300000000';

    public async up (queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "audit_logs" ADD "apiTokenId" integer`);
        await queryRunner.query(`CREATE INDEX "IDX_audit_logs_apiTokenId" ON "audit_logs" ("apiTokenId") `);
    }

    public async down (queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_audit_logs_apiTokenId"`);
        await queryRunner.query(`ALTER TABLE "audit_logs" DROP COLUMN "apiTokenId"`);
    }
}
