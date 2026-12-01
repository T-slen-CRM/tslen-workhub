import { MigrationInterface, QueryRunner } from "typeorm";
import { generateProjectKeys, ProjectKeySource } from "@tslen-workhub/shared";

/**
 * Project keys and Task keys (issue #33, ADR 0005). Every existing Project
 * gets a generated key that a Company admin may correct once
 * ("keyChangeable"; the corrected-away key is kept in "previousKey");
 * every existing project task gets a per-Project
 * number in creation order, and the Project's counter starts after the
 * highest one. Task numbers come from "lastTaskNumber", which only goes up,
 * so a number is never reused; old keys of moved tasks live in "taskKeyAlias".
 */
export class AddProjectAndTaskKeys1796100000000 implements MigrationInterface {
    name = 'AddProjectAndTaskKeys1796100000000'

    public async up (queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "taskProject" ADD "key" character varying(6)`);
        await queryRunner.query(`ALTER TABLE "taskProject" ADD "keyChangeable" boolean NOT NULL DEFAULT false`);
        await queryRunner.query(`ALTER TABLE "taskProject" ADD "previousKey" character varying(6)`);
        await queryRunner.query(`ALTER TABLE "taskProject" ADD "lastTaskNumber" integer NOT NULL DEFAULT 0`);
        await queryRunner.query(`ALTER TABLE "tasks" ADD "number" integer`);

        const projects: ProjectKeySource[] = await queryRunner.query(`SELECT "id", "companyId", "name" FROM "taskProject" ORDER BY "id"`);
        for (const [id, key] of generateProjectKeys(projects)) {
            await queryRunner.query(`UPDATE "taskProject" SET "key" = $1, "keyChangeable" = true WHERE "id" = $2`, [key, id]);
        }
        await queryRunner.query(`ALTER TABLE "taskProject" ALTER COLUMN "key" SET NOT NULL`);
        await queryRunner.query(`ALTER TABLE "taskProject" ADD CONSTRAINT "CHK_taskProject_key_format" CHECK ("key" ~ '^[A-Z]{2,6}$')`);
        await queryRunner.query(`CREATE UNIQUE INDEX "taskProject_companyId_key_uq" ON "taskProject" ("companyId", "key")`);
        // A corrected generated key stays an alias of its Project and is never reissued in the Company.
        await queryRunner.query(`CREATE UNIQUE INDEX "taskProject_companyId_previousKey_uq" ON "taskProject" ("companyId", "previousKey") WHERE "previousKey" IS NOT NULL`);

        await queryRunner.query(`
            UPDATE "tasks" t SET "number" = n."rn"
            FROM (
                SELECT "id", ROW_NUMBER() OVER (PARTITION BY "projectId" ORDER BY "createdAt" ASC NULLS FIRST, "id" ASC) AS "rn"
                FROM "tasks"
                WHERE "projectId" IS NOT NULL
            ) n
            WHERE t."id" = n."id"
        `);
        await queryRunner.query(`
            UPDATE "taskProject" p SET "lastTaskNumber" = m."maxNumber"
            FROM (
                SELECT "projectId", MAX("number") AS "maxNumber"
                FROM "tasks"
                WHERE "projectId" IS NOT NULL
                GROUP BY "projectId"
            ) m
            WHERE p."id" = m."projectId"
        `);
        await queryRunner.query(`CREATE UNIQUE INDEX "tasks_projectId_number_uq" ON "tasks" ("projectId", "number")`);

        await queryRunner.query(`CREATE TABLE "taskKeyAlias" ("id" SERIAL NOT NULL, "taskId" integer NOT NULL, "projectId" integer NOT NULL, "number" integer NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_taskKeyAlias_id" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "taskKeyAlias_projectId_number_uq" ON "taskKeyAlias" ("projectId", "number")`);
        await queryRunner.query(`CREATE INDEX "taskKeyAlias_taskId_idx" ON "taskKeyAlias" ("taskId")`);
        await queryRunner.query(`ALTER TABLE "taskKeyAlias" ADD CONSTRAINT "FK_taskKeyAlias_taskId" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "taskKeyAlias" ADD CONSTRAINT "FK_taskKeyAlias_projectId" FOREIGN KEY ("projectId") REFERENCES "taskProject"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down (queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE IF EXISTS "taskKeyAlias"`);
        await queryRunner.query(`DROP INDEX IF EXISTS "tasks_projectId_number_uq"`);
        await queryRunner.query(`ALTER TABLE "tasks" DROP COLUMN IF EXISTS "number"`);
        await queryRunner.query(`DROP INDEX IF EXISTS "taskProject_companyId_previousKey_uq"`);
        await queryRunner.query(`DROP INDEX IF EXISTS "taskProject_companyId_key_uq"`);
        await queryRunner.query(`ALTER TABLE "taskProject" DROP CONSTRAINT IF EXISTS "CHK_taskProject_key_format"`);
        await queryRunner.query(`ALTER TABLE "taskProject" DROP COLUMN IF EXISTS "lastTaskNumber"`);
        await queryRunner.query(`ALTER TABLE "taskProject" DROP COLUMN IF EXISTS "previousKey"`);
        await queryRunner.query(`ALTER TABLE "taskProject" DROP COLUMN IF EXISTS "keyChangeable"`);
        await queryRunner.query(`ALTER TABLE "taskProject" DROP COLUMN IF EXISTS "key"`);
    }
}
