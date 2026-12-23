BEGIN;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Diet" AS ENUM ('veg', 'egg', 'nonveg');

-- CreateEnum
CREATE TYPE "Allergen" AS ENUM ('gluten', 'tree_nut', 'peanut', 'soy', 'dairy', 'egg', 'shellfish');

-- CreateTable
CREATE TABLE "Restaurant" (
    "id" VARCHAR(4) NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "cuisine" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "lat" DECIMAL(7,5) NOT NULL,
    "lng" DECIMAL(8,5) NOT NULL,
    "rating" DECIMAL(2,1) NOT NULL,
    "open_hours" TEXT NOT NULL,
    "is_open" BOOLEAN NOT NULL,
    "price_band" SMALLINT NOT NULL,

    CONSTRAINT "Restaurant_pkey" PRIMARY KEY ("id"),
    CHECK ("id" ~ '^R[0-9]{3}$'),
    CHECK ("lat" BETWEEN -90 AND 90 AND "lng" BETWEEN -180 AND 180),
    CHECK ("rating" BETWEEN 0 AND 5),
    CHECK ("price_band" BETWEEN 1 AND 4),
    CHECK ("open_hours" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-3]):[0-5][0-9]$')
);

-- CreateTable
CREATE TABLE "Dish" (
    "id" VARCHAR(5) NOT NULL,
    "restaurant_id" VARCHAR(4) NOT NULL,
    "name" TEXT NOT NULL,
    "veg_type" "Diet" NOT NULL,
    "jain_friendly" BOOLEAN NOT NULL,
    "spice_level" SMALLINT NOT NULL,
    "allergens" "Allergen"[] NOT NULL,
    "price" INTEGER NOT NULL,
    "prep_minutes" SMALLINT NOT NULL,
    "rating" DECIMAL(2,1) NOT NULL,

    CONSTRAINT "Dish_pkey" PRIMARY KEY ("id"),
    CHECK ("id" ~ '^D[0-9]{4}$'),
    CHECK ("rating" BETWEEN 0 AND 5),
    CHECK ("spice_level" BETWEEN 0 AND 5),
    CHECK ("price" > 0 AND "prep_minutes" > 0),
    CHECK (NOT "jain_friendly" OR "veg_type" = 'veg'),
    CHECK (array_position("allergens", NULL) IS NULL)
);

-- CreateIndex
CREATE INDEX "Restaurant_city_is_open_cuisine_idx" ON "Restaurant"("city", "is_open", "cuisine");

-- CreateIndex
CREATE INDEX "Dish_restaurant_id_veg_type_price_idx" ON "Dish"("restaurant_id", "veg_type", "price");

-- AddForeignKey
ALTER TABLE "Dish" ADD CONSTRAINT "Dish_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

COMMIT;
