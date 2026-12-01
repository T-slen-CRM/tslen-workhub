import { MigrationInterface, QueryRunner } from 'typeorm';

// New Companies start with Agent access off. Companies that already have
// at least one API token start with it on, so their tokens keep working.
export class AddCompanyAgentAccess1796200000000 implements MigrationInterface {
    name = 'AddCompanyAgentAccess1796200000000';

    public async up (queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "company" ADD "agentAccess" boolean NOT NULL DEFAULT false`);
        await queryRunner.query(`
            UPDATE "company" SET "agentAccess" = true
            WHERE "id" IN (
                SELECT DISTINCT "u"."companyId" FROM "apiTokens" "t"
                JOIN "users" "u" ON "u"."id" = "t"."userId"
                WHERE "u"."companyId" IS NOT NULL
            )
        `);
    }

    public async down (queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "company" DROP COLUMN "agentAccess"`);
    }
}
