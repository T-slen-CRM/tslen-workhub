-- Tenant ownership null-count snapshot (read-only).
--
-- Counts rows that lack tenant ownership data before the shared-tenant
-- authorization backfills run. Informs the Task 6 backfills; it does not
-- modify anything.
--
-- Run (read-only, stops on first error):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/sql/tenant-ownership-null-counts.sql
--
-- The whole script runs inside a READ ONLY transaction that is always rolled
-- back, so it cannot write even if a statement is edited by mistake.

BEGIN READ ONLY;

SELECT 'taskProjectPermission.permission IS NULL' AS check_name,
       COUNT(*) AS row_count
FROM "taskProjectPermission"
WHERE "permission" IS NULL

UNION ALL

SELECT 'tasks.projectId IS NULL' AS check_name,
       COUNT(*) AS row_count
FROM tasks
WHERE "projectId" IS NULL

UNION ALL

SELECT 'taskProject.companyId IS NULL' AS check_name,
       COUNT(*) AS row_count
FROM "taskProject"
WHERE "companyId" IS NULL

UNION ALL

SELECT 'posts.companyId IS NULL' AS check_name,
       COUNT(*) AS row_count
FROM posts
WHERE "companyId" IS NULL

UNION ALL

SELECT 'usersGroup.companyId IS NULL' AS check_name,
       COUNT(*) AS row_count
FROM "usersGroup"
WHERE "companyId" IS NULL

UNION ALL

SELECT 'users.companyId IS NULL' AS check_name,
       COUNT(*) AS row_count
FROM users
WHERE "companyId" IS NULL

UNION ALL

SELECT 'inventory.userId IS NULL' AS check_name,
       COUNT(*) AS row_count
FROM inventory
WHERE "userId" IS NULL

UNION ALL

SELECT 'taskAttachments.taskId IS NULL' AS check_name,
       COUNT(*) AS row_count
FROM "taskAttachments"
WHERE "taskId" IS NULL

UNION ALL

-- Job positions referenced by users of more than one company. row_count is the
-- number of distinct jobPosition values that span more than one companyId.
SELECT 'jobPosition shared by users of >1 company' AS check_name,
       COUNT(*) AS row_count
FROM (
    SELECT u."jobPosition"
    FROM users u
    WHERE u."jobPosition" IS NOT NULL
    GROUP BY u."jobPosition"
    HAVING COUNT(DISTINCT u."companyId") > 1
) AS shared_job_positions

UNION ALL

-- Legacy tasks stored the creator's email in createdBy. Without a project they
-- have no company to resolve through, so they become unreachable.
SELECT 'tasks without project and non-numeric createdBy (legacy email)' AS check_name,
       COUNT(*) AS row_count
FROM tasks
WHERE "projectId" IS NULL AND "createdBy" !~ '^[0-9]+$'

UNION ALL

-- Job positions no user holds cannot be assigned a company by the backfill, so
-- they keep companyId NULL and disappear from the per-company dropdowns.
SELECT 'jobPosition not held by any user (will keep companyId NULL)' AS check_name,
       COUNT(*) AS row_count
FROM "jobPosition" jp
WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u."jobPosition" = jp."id")

UNION ALL

-- The backfill inserts per-company copies of shared positions; the id sequence
-- must be ahead of MAX(id) or those inserts collide. row_count = 1 means the
-- sequence is BEHIND the max id (problem), 0 means it is fine.
SELECT 'jobPosition id sequence last_value < MAX(id) (1 = problem)' AS check_name,
       CASE WHEN COALESCE(pg_sequence_last_value(pg_get_serial_sequence('"jobPosition"', 'id')::regclass), 0)
                 < COALESCE((SELECT MAX("id") FROM "jobPosition"), 0)
            THEN 1 ELSE 0 END AS row_count

UNION ALL

-- Raw values for the sequence check above.
SELECT 'jobPosition id sequence last_value (informational)' AS check_name,
       COALESCE(pg_sequence_last_value(pg_get_serial_sequence('"jobPosition"', 'id')::regclass), 0) AS row_count

UNION ALL

SELECT 'jobPosition MAX(id) (informational)' AS check_name,
       COALESCE((SELECT MAX("id") FROM "jobPosition"), 0) AS row_count;

ROLLBACK;
