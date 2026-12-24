BEGIN;
SET LOCAL lock_timeout = '5s';

-- Widen only the saved preference vocabulary. Dish classifications stay unchanged.
ALTER TABLE "User" DROP CONSTRAINT "User_diet_check",
  ADD CONSTRAINT "User_diet_check" CHECK ("diet" IN ('veg', 'jain', 'eggetarian', 'nonveg'));

COMMIT;
