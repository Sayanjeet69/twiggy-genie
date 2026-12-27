BEGIN;
SET LOCAL lock_timeout = '5s';

-- One new table. No existing table, column or row is changed.
-- CreateTable
CREATE TABLE "SavedChat" (
    "userId" UUID NOT NULL,
    "data" JSONB NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SavedChat_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "SavedChat_expiresAt_idx" ON "SavedChat"("expiresAt");

-- AddForeignKey
ALTER TABLE "SavedChat" ADD CONSTRAINT "SavedChat_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
