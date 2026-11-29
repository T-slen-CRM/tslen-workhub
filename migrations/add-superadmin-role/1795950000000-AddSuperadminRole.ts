import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * The `superadmin` role exists in the shared Role enum but initial-schema's
 * Postgres enum only has user/admin/manager, so no superadmin row could be
 * stored. Adding an enum value is not reversible in Postgres without
 * rebuilding the type, so `down` leaves it in place (harmless if unused).
 */
export class AddSuperadminRole1795950000000 implements MigrationInterface {
    name = 'AddSuperadminRole1795950000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TYPE "public"."users_role_enum" ADD VALUE IF NOT EXISTS 'superadmin'`);
    }

    public async down(): Promise<void> {
        // Intentionally a no-op: see the class comment.
    }
}
