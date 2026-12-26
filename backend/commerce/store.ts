import type { Prisma, PrismaClient } from "../../database/generated/client.js";
import {
  CommerceError,
  prefs,
  addressBook,
  type Address,
  type Preferences,
} from "./input.js";
import { repaired, safetySchema, type Safety } from "./safety.js";
import type { Line } from "./rules.js";
export type Tx = Prisma.TransactionClient;
export type Run = <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>;
export function transactions(db: PrismaClient): Run {
  return (fn) =>
    db.$transaction(fn, {
      isolationLevel: "ReadCommitted",
      maxWait: 15000,
      timeout: 45000,
    });
}
export type Owner = {
  email: string | null;
  displayName: string | null;
  addresses: Address[];
  safety: Safety;
  userId: string;
  version: number;
  preferences: Preferences;
  expiresAt: Date;
};
export async function lockOwner(
  tx: Tx,
  hash: string,
  now: () => Date,
  audience: "trusted" | "mcp" = "trusted",
): Promise<Owner> {
  const mcp = audience === "mcp";
  // Preference edits, revocation and checkout all take the same per-user lock.
  const [session] = await tx.$queryRaw<
    (Preferences & {
      safety: unknown;
      email: string | null;
      displayName: string | null;
      addresses: unknown;
      userId: string;
      version: number;
      expiresAt: Date;
    })[]
  >`
 SELECT u.email,u."displayName",u.addresses,u.safety,c."userId",c.version,s."expiresAt",u.diet,u.city,u.lat,u.lng,u.budget,
 CASE WHEN u."allergiesDeclared" THEN u.exclusions::text[] ELSE NULL END AS exclusions
 FROM "AuthSession" s JOIN "Cart" c ON c."userId"=s."userId" JOIN "User" u ON u.id=c."userId"
 WHERE ((s."tokenHash"=${hash} AND NOT ${mcp}) OR (s."mcpTokenHash"=${hash} AND ${mcp})) AND s."mcpTokenHash" IS NOT NULL AND s."revokedAt" IS NULL FOR UPDATE OF c,s,u`;
  if (!session || session.expiresAt <= now())
    throw new CommerceError(401, "Invalid or expired session.");
  const {
    userId,
    version,
    expiresAt,
    safety,
    email,
    displayName,
    addresses,
    ...rest
  } = session;
  const stored = safetySchema.parse(safety);
  const owner = {
    userId,
    version,
    expiresAt,
    email,
    displayName,
    addresses: addressBook.parse(addresses),
    safety: repaired(stored),
    preferences: prefs.parse(rest),
  };
  if (owner.safety === stored) return owner;
  // An approval given before the repair carries the old version.
  return { ...owner, version: await saveSafety(tx, owner, owner.safety) };
}
export async function linesFor(tx: Tx, userId: string) {
  // Lock catalogue inputs through checkout and bind row versions to the preview.
  return tx.$queryRaw<
    Line[]
  >`SELECT d.id AS "dishId",d.name,i.quantity,d.price AS "unitPrice",
 d.rating::float8 AS "dishRating",r.rating::float8 AS "restaurantRating",d.spice_level,d.veg_type::text AS veg_type,d.jain_friendly,d.allergens::text[] AS allergens,d.prep_minutes,
 r.id AS "restaurantId",r.name AS "restaurantName",r.city,r.lat::float8 AS lat,r.lng::float8 AS lng,r.is_open,r.open_hours,
 d.xmin::text AS "dishRevision",r.xmin::text AS "restaurantRevision"
 FROM "CartItem" i JOIN "Dish" d ON i."dishId"=d.id JOIN "Restaurant" r ON r.id=d.restaurant_id
 WHERE i."userId"=${userId}::uuid ORDER BY d.id FOR SHARE OF d,r`;
}
export async function bump(tx: Tx, { userId, version }: Owner) {
  await tx.cart.update({
    where: { userId, version },
    data: { version: { increment: 1 } },
  });
  return version + 1;
}
export async function saveSafety(tx: Tx, owner: Owner, safety: Safety) {
  await tx.user.update({ where: { id: owner.userId }, data: { safety } });
  return bump(tx, owner);
}
export const orderFields = {
  id: true,
  restaurantId: true,
  status: true,
  total: true,
  placedAt: true,
  cancelledAt: true,
  etaMinutes: true,
  items: {
    select: { dishId: true, name: true, quantity: true, unitPrice: true },
    orderBy: { dishId: "asc" },
  },
} satisfies Prisma.OrderSelect;
