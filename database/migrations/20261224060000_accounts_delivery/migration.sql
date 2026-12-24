BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE "User"
  ADD COLUMN "email" VARCHAR(254),
  ADD COLUMN "passwordHash" TEXT,
  ADD COLUMN "displayName" VARCHAR(80),
  ADD COLUMN "addresses" JSONB NOT NULL DEFAULT '[]',
  ADD CHECK (("email" IS NULL) = ("passwordHash" IS NULL)),
  ADD CHECK ("email" = lower(btrim("email"))),
  ADD CHECK (jsonb_typeof("addresses") = 'array' AND jsonb_array_length("addresses") <= 10);
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
ALTER TABLE "Order" ADD COLUMN "delivery" JSONB;

-- No statement uses the new value before commit.
ALTER TYPE "OrderStatus" ADD VALUE 'ACCEPTED' AFTER 'PLACED';
COMMIT;
