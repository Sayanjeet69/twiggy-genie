import {
  createHash,
  createHmac,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import { CommerceError, type EvaluatorProfile } from "./input.js";
import { lockOwner, type Run, type Tx } from "./store.js";

export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const issue = () => randomBytes(32).toString("base64url");
export const mcpCredential = (trusted: string) =>
  createHmac("sha256", trusted).update("twiggy/mcp/v1").digest("base64url");
export const browserTag = (trusted: string) =>
  createHmac("sha256", trusted)
    .update("twiggy/browser-context/v1")
    .digest("hex")
    .slice(0, 32);
const credentials = z.strictObject({
  email: z.string().trim().max(254).toLowerCase().pipe(z.email()),
  password: z
    .string()
    .min(12)
    .max(128)
    .refine((p) => p.trim().length >= 12 && Buffer.byteLength(p) <= 256),
});
let hashing = 0;
async function derive(password: string, salt: string) {
  if (hashing >= 2)
    throw new CommerceError(429, "Login busy. Please retry shortly.");
  hashing++;
  try {
    return await new Promise<Buffer>((resolve, reject) =>
      scrypt(
        password,
        salt,
        64,
        { N: 65536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 },
        (err, key) => (err ? reject(err) : resolve(key)),
      ),
    );
  } finally {
    hashing--;
  }
}

export function identities(run: Run, now: () => Date) {
  function fresh() {
    const token = issue(),
      expiresAt = new Date(+now() + 86400000);
    const data = {
      tokenHash: digest(token),
      mcpTokenHash: digest(mcpCredential(token)),
      expiresAt,
    };
    return { token, expiresAt, data };
  }
  async function createIdentity(
    profile?: EvaluatorProfile,
    account?: { email: string; passwordHash: string },
  ) {
    const { token, expiresAt, data } = fresh();
    await run((tx) =>
      tx.user.create({
        data: {
          ...account,
          ...(profile && {
            diet: profile.diet,
            city: profile.city,
            budget: profile.budget,
            exclusions: profile.allergens ?? [],
            allergiesDeclared: profile.allergens != null,
          }),
          cart: { create: {} },
          session: { create: data },
        },
        select: { id: true },
      }),
    );
    return {
      token: profile ? mcpCredential(token) : token,
      expiresAt,
      version: 0,
    };
  }
  async function rotate(tx: Tx, userId: string) {
    const { token, expiresAt, data } = fresh();
    await tx.authSession.update({
      where: { userId },
      data: { ...data, revokedAt: null },
    });
    const { version } = await tx.cart.update({
      where: { userId },
      data: { version: { increment: 1 } },
      select: { version: true },
    });
    return { token, expiresAt, version };
  }
  async function session(bearer: string, action: "mcp" | "renew") {
    return run(async (tx) => {
      const owner = await lockOwner(tx, digest(bearer), now);
      return action === "mcp"
        ? { token: mcpCredential(bearer), expiresAt: owner.expiresAt }
        : rotate(tx, owner.userId);
    });
  }
  async function authenticate(
    action: "register" | "login",
    input: unknown,
    current?: string,
  ) {
    const { email, password } = credentials.parse(input);
    if (action === "register") {
      const salt = randomBytes(16).toString("hex");
      const account = {
        email,
        passwordHash:
          salt + ":" + (await derive(password, salt)).toString("hex"),
      };
      try {
        if (!current) return await createIdentity(undefined, account);
        return await run(async (tx) => {
          const owner = await lockOwner(tx, digest(current), now);
          if (owner.email) throw new CommerceError(409, "Already registered.");
          await tx.user.update({
            where: { id: owner.userId },
            data: account,
            select: { id: true },
          });
          return rotate(tx, owner.userId);
        });
      } catch (e) {
        if (e instanceof Error && "code" in e && e.code === "P2002")
          throw new CommerceError(
            409,
            "Registration unavailable. Try signing in.",
          );
        throw e;
      }
    }
    const user = await run((tx) =>
      tx.user.findUnique({
        where: { email },
        select: { id: true, passwordHash: true },
      }),
    );
    // Run the same expensive operation for an unknown account.
    const [salt, expected] = user?.passwordHash?.split(":") ?? [
      randomBytes(16).toString("hex"),
      "0".repeat(128),
    ];
    const valid = timingSafeEqual(
      await derive(password, salt),
      Buffer.from(expected, "hex"),
    );
    if (!valid || !user?.passwordHash)
      throw new CommerceError(401, "Invalid email or password.");
    return run(async (tx) => {
      if (current) {
        const previous = await tx.authSession.findUnique({
          where: { tokenHash: digest(current) },
          select: { userId: true },
        });
        if (previous && previous.userId !== user.id) {
          await tx.authSession.updateMany({
            where: { tokenHash: digest(current), revokedAt: null },
            data: { revokedAt: now() },
          });
        }
      }
      return rotate(tx, user.id);
    });
  }
  return {
    create: (profile?: EvaluatorProfile) => createIdentity(profile),
    session,
    authenticate,
  };
}
