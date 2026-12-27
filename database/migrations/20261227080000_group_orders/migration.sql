BEGIN;
SET LOCAL lock_timeout = '5s';

-- Three new tables. No existing table, column or row is changed.
-- CreateEnum
CREATE TYPE "GroupStatus" AS ENUM ('OPEN', 'REVIEW', 'PLACED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "GroupMemberState" AS ENUM ('ACTIVE', 'LEFT', 'REMOVED');

-- CreateTable
CREATE TABLE "GroupOrder" (
    "id" UUID NOT NULL,
    "organizerId" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "status" "GroupStatus" NOT NULL DEFAULT 'OPEN',
    "revision" INTEGER NOT NULL DEFAULT 0,
    "restaurantId" VARCHAR(4),
    "inviteHash" CHAR(64),
    "inviteExpiresAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "orderId" UUID,

    CONSTRAINT "GroupOrder_pkey" PRIMARY KEY ("id"),
    CHECK (length(btrim("name")) > 0),
    CHECK ("revision" >= 0),
    CHECK ("expiresAt" > "createdAt"),
    CHECK ("inviteHash" IS NULL OR "inviteExpiresAt" IS NOT NULL),
    CHECK (("status" = 'PLACED') = ("orderId" IS NOT NULL)),
    CHECK ("status" NOT IN ('REVIEW', 'PLACED') OR "restaurantId" IS NOT NULL)
);

-- CreateTable
CREATE TABLE "GroupMember" (
    "groupId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" VARCHAR(40) NOT NULL,
    "state" "GroupMemberState" NOT NULL DEFAULT 'ACTIVE',
    "joinedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "GroupMember_pkey" PRIMARY KEY ("groupId","userId"),
    CHECK (length(btrim("name")) > 0)
);

-- CreateTable
CREATE TABLE "GroupContribution" (
    "groupId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "dishId" VARCHAR(5) NOT NULL,
    "quantity" SMALLINT NOT NULL,
    "addedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "GroupContribution_pkey" PRIMARY KEY ("groupId","userId","dishId"),
    CHECK ("quantity" BETWEEN 1 AND 100)
);

-- CreateIndex
CREATE UNIQUE INDEX "GroupOrder_inviteHash_key" ON "GroupOrder"("inviteHash");

-- CreateIndex
CREATE UNIQUE INDEX "GroupOrder_orderId_key" ON "GroupOrder"("orderId");

-- CreateIndex
CREATE INDEX "GroupOrder_organizerId_status_expiresAt_idx" ON "GroupOrder"("organizerId", "status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "GroupMember_id_key" ON "GroupMember"("id");

-- CreateIndex
CREATE INDEX "GroupMember_userId_state_idx" ON "GroupMember"("userId", "state");

-- AddForeignKey
ALTER TABLE "GroupOrder" ADD CONSTRAINT "GroupOrder_organizerId_fkey" FOREIGN KEY ("organizerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupOrder" ADD CONSTRAINT "GroupOrder_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "GroupOrder" ADD CONSTRAINT "GroupOrder_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupMember" ADD CONSTRAINT "GroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "GroupOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupMember" ADD CONSTRAINT "GroupMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupContribution" ADD CONSTRAINT "GroupContribution_groupId_userId_fkey" FOREIGN KEY ("groupId", "userId") REFERENCES "GroupMember"("groupId", "userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupContribution" ADD CONSTRAINT "GroupContribution_dishId_fkey" FOREIGN KEY ("dishId") REFERENCES "Dish"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

COMMIT;
