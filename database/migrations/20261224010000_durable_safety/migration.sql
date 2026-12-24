BEGIN;
SET LOCAL lock_timeout = '5s';

-- Legacy sessions have no scoped credential and cannot authenticate.
ALTER TABLE "User" ADD COLUMN "safety" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "AuthSession" ADD COLUMN "mcpTokenHash" CHAR(64);
CREATE UNIQUE INDEX "AuthSession_mcpTokenHash_key" ON "AuthSession"("mcpTokenHash");

COMMIT;
