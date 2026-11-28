import { MigrationInterface, QueryRunner } from "typeorm";

export class AddTenantOwnershipColumns1795865656701 implements MigrationInterface {
    name = 'AddTenantOwnershipColumns1795865656701'

    public async up(queryRunner: QueryRunner): Promise<void> {
        // 1. Columns + indexes
        await queryRunner.query(`ALTER TABLE "inventory" ADD COLUMN IF NOT EXISTS "companyId" integer`);
        await queryRunner.query(`ALTER TABLE "jobPosition" ADD COLUMN IF NOT EXISTS "companyId" integer`);
        await queryRunner.query(`ALTER TABLE "taskAttachments" ADD COLUMN IF NOT EXISTS "uploadedBy" integer`);
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS "inventory_companyId_idx" ON "inventory" ("companyId")`);
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS "jobPosition_companyId_idx" ON "jobPosition" ("companyId")`);

        // 2. Member rows without a permission count as write
        await queryRunner.query(`UPDATE "taskProjectPermission" SET "permission" = 'write' WHERE "permission" IS NULL`);

        // 3. Posts: owner company = author's company
        await queryRunner.query(`
            UPDATE "posts" p SET "companyId" = u."companyId"
            FROM "users" u
            WHERE p."companyId" IS NULL AND u."id" = p."userId" AND u."companyId" IS NOT NULL
        `);

        // 4. Projects: single company shared by all members
        await queryRunner.query(`
            UPDATE "taskProject" tp SET "companyId" = m."companyId"
            FROM (
                SELECT pp."projectId", MIN(u."companyId") AS "companyId"
                FROM "taskProjectPermission" pp
                JOIN "users" u ON u."id" = pp."userId"
                WHERE pp."projectId" IS NOT NULL
                GROUP BY pp."projectId"
                HAVING COUNT(*) = COUNT(u."companyId") AND COUNT(DISTINCT u."companyId") = 1
            ) m
            WHERE tp."companyId" IS NULL AND tp."id" = m."projectId"
        `);

        // 5. Groups: single company shared by all members
        await queryRunner.query(`
            UPDATE "usersGroup" g SET "companyId" = m."companyId"
            FROM (
                SELECT r."groupId", MIN(u."companyId") AS "companyId"
                FROM "userRelationToGroup" r
                JOIN "users" u ON u."id" = r."userId"
                WHERE r."groupId" IS NOT NULL
                GROUP BY r."groupId"
                HAVING COUNT(*) = COUNT(u."companyId") AND COUNT(DISTINCT u."companyId") = 1
            ) m
            WHERE g."companyId" IS NULL AND g."id" = m."groupId"
        `);

        // 6. Inventory: holder's company, else company of the latest history user
        await queryRunner.query(`
            UPDATE "inventory" i SET "companyId" = u."companyId"
            FROM "users" u
            WHERE i."companyId" IS NULL AND u."id" = i."userId" AND u."companyId" IS NOT NULL
        `);
        await queryRunner.query(`
            UPDATE "inventory" i SET "companyId" = u."companyId"
            FROM "users" u
            WHERE i."companyId" IS NULL
              AND u."id" = (
                  SELECT h."userId" FROM "inventoryByUserHistory" h
                  WHERE h."inventoryId" = i."id"
                  ORDER BY h."id" DESC LIMIT 1
              )
              AND u."companyId" IS NOT NULL
        `);

        // 7. Job positions (users."jobPosition" is an integer FK in the DB).
        // One company: set it. Several: lowest company keeps the row, every
        // other company gets its own copy and its users are repointed.
        await queryRunner.query(`
            UPDATE "jobPosition" jp SET "companyId" = m."companyId"
            FROM (
                SELECT u."jobPosition" AS "positionId", MIN(u."companyId") AS "companyId"
                FROM "users" u
                WHERE u."jobPosition" IS NOT NULL AND u."companyId" IS NOT NULL
                GROUP BY u."jobPosition"
            ) m
            WHERE jp."companyId" IS NULL AND jp."id" = m."positionId"
        `);
        await queryRunner.query(`
            DO $$
            DECLARE
                r RECORD;
                new_id integer;
            BEGIN
                FOR r IN
                    SELECT DISTINCT jp."id" AS "positionId", jp."title", u."companyId" AS "companyId"
                    FROM "jobPosition" jp
                    JOIN "users" u ON u."jobPosition" = jp."id"
                    WHERE u."companyId" IS NOT NULL AND u."companyId" <> jp."companyId"
                    ORDER BY jp."id", u."companyId"
                LOOP
                    INSERT INTO "jobPosition" ("title", "companyId") VALUES (r."title", r."companyId")
                    RETURNING "id" INTO new_id;
                    UPDATE "users" SET "jobPosition" = new_id
                    WHERE "jobPosition" = r."positionId" AND "companyId" = r."companyId";
                END LOOP;
            END
            $$
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        // NOTE: the data backfills (permissions, posts, projects, groups,
        // inventory, job position copies) are intentionally NOT reversed.
        await queryRunner.query(`DROP INDEX IF EXISTS "jobPosition_companyId_idx"`);
        await queryRunner.query(`DROP INDEX IF EXISTS "inventory_companyId_idx"`);
        await queryRunner.query(`ALTER TABLE "taskAttachments" DROP COLUMN IF EXISTS "uploadedBy"`);
        await queryRunner.query(`ALTER TABLE "jobPosition" DROP COLUMN IF EXISTS "companyId"`);
        await queryRunner.query(`ALTER TABLE "inventory" DROP COLUMN IF EXISTS "companyId"`);
    }

}
