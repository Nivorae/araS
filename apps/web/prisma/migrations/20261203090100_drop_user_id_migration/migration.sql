-- The Clerk dev→prod id map. Its own comment said to drop it once
-- CLERK_LEGACY_SECRET_KEY was gone from Vercel and old builds were out of
-- circulation; that happened on 2026-08-11 and nothing has read it since. It
-- still held every migrated user's email, including users who have since
-- deleted their account.
--
-- Apply only after the code that no longer references the table is deployed.
-- DropTable
DROP TABLE "UserIdMigration";
