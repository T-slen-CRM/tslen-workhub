import { MigrationInterface, QueryRunner } from 'typeorm';

// Existing tokens become read-write with no expiry, so they keep working
// exactly as before.
export class AddApiTokenScopeExpiryRevocation1796000000000 implements MigrationInterface {
    name = 'AddApiTokenScopeExpiryRevocation1796000000000';

    public async up (queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "apiTokens" ADD "scope" character varying(20) NOT NULL DEFAULT 'read-write'`);
        await queryRunner.query(`ALTER TABLE "apiTokens" ADD "expiresAt" TIMESTAMP`);
        await queryRunner.query(`ALTER TABLE "apiTokens" ADD "revokedAt" TIMESTAMP`);
    }

    public async down (queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "apiTokens" DROP COLUMN "revokedAt"`);
        await queryRunner.query(`ALTER TABLE "apiTokens" DROP COLUMN "expiresAt"`);
        await queryRunner.query(`ALTER TABLE "apiTokens" DROP COLUMN "scope"`);
    }
}
