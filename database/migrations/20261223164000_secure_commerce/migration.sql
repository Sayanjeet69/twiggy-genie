BEGIN;
SET LOCAL lock_timeout = '5s';

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PLACED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ApprovalStage" AS ENUM ('REVIEW', 'EXTRA', 'READY', 'USED');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "diet" TEXT,
    "exclusions" "Allergen"[] NOT NULL DEFAULT ARRAY[]::"Allergen"[],
    "allergiesDeclared" BOOLEAN NOT NULL DEFAULT false,
    "city" TEXT,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "budget" INTEGER,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id"),
    CHECK ("diet" IN ('veg','jain','nonveg')),
    CHECK ("budget" BETWEEN 1 AND 10000000),
    CHECK (("lat" IS NULL) = ("lng" IS NULL)),
    CHECK ("lat" BETWEEN -90 AND 90 AND "lng" BETWEEN -180 AND 180),
    CHECK ("allergiesDeclared" OR cardinality("exclusions") = 0),
    CHECK (array_position("exclusions", NULL) IS NULL)
);

-- CreateTable
CREATE TABLE "AuthSession" (
    "tokenHash" CHAR(64) NOT NULL,
    "userId" UUID NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("tokenHash")
);

-- CreateTable
CREATE TABLE "Cart" (
    "userId" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Cart_pkey" PRIMARY KEY ("userId"),
    CHECK ("version" >= 0)
);

-- CreateTable
CREATE TABLE "CartItem" (
    "userId" UUID NOT NULL,
    "dishId" VARCHAR(5) NOT NULL,
    "quantity" SMALLINT NOT NULL,

    CONSTRAINT "CartItem_pkey" PRIMARY KEY ("userId","dishId"),
    CHECK ("quantity" BETWEEN 1 AND 100)
);

-- CreateTable
CREATE TABLE "CheckoutConfirmation" (
    "userId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "snapshotHash" CHAR(64) NOT NULL,
    "total" INTEGER NOT NULL,
    "maxEta" INTEGER,
    "stage" "ApprovalStage" NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),

    CONSTRAINT "CheckoutConfirmation_pkey" PRIMARY KEY ("userId","version"),
    CHECK ("total" > 0),
    CHECK (("stage" = 'USED') = ("consumedAt" IS NOT NULL)),
    CHECK ("stage" <> 'EXTRA' OR "total" > 2000)
);

-- CreateTable
CREATE TABLE "Order" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "restaurantId" VARCHAR(4) NOT NULL,
    "total" INTEGER NOT NULL,
    "etaMinutes" INTEGER,
    "status" "OrderStatus" NOT NULL DEFAULT 'PLACED',
    "placedAt" TIMESTAMPTZ(3) NOT NULL,
    "cancelledAt" TIMESTAMPTZ(3),

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id"),
    CHECK ("total" > 0),
    CHECK (("status" = 'CANCELLED') = ("cancelledAt" IS NOT NULL))
);

-- CreateTable
CREATE TABLE "OrderItem" (
    "orderId" UUID NOT NULL,
    "dishId" VARCHAR(5) NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" SMALLINT NOT NULL,
    "unitPrice" INTEGER NOT NULL,

    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("orderId","dishId"),
    CHECK ("quantity" BETWEEN 1 AND 100 AND "unitPrice" > 0)
);

-- CreateIndex
CREATE UNIQUE INDEX "AuthSession_userId_key" ON "AuthSession"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "CheckoutConfirmation_tokenHash_key" ON "CheckoutConfirmation"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "Order_userId_version_key" ON "Order"("userId", "version");

-- AddForeignKey
ALTER TABLE "AuthSession" ADD CONSTRAINT "AuthSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cart" ADD CONSTRAINT "Cart_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Cart"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_dishId_fkey" FOREIGN KEY ("dishId") REFERENCES "Dish"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CheckoutConfirmation" ADD CONSTRAINT "CheckoutConfirmation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Cart"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_userId_version_fkey" FOREIGN KEY ("userId", "version") REFERENCES "CheckoutConfirmation"("userId", "version") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_dishId_fkey" FOREIGN KEY ("dishId") REFERENCES "Dish"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

COMMIT;
