import type { Prisma } from "../../database/generated/client.js";
import { digest } from "./auth.js";
import { lockOwner, type Run } from "./store.js";

/** How long a conversation stays after its last message. */
const kept = 86400000;
/**
 * One conversation per user, so that it survives a refresh and a restart. It never
 * holds an approval, a confirmation or a token. The chat works without this store.
 */
export function savedChats(run: Run, now: () => Date) {
  const owned = <T>(
    bearer: string,
    job: (tx: Parameters<Parameters<Run>[0]>[0], userId: string) => Promise<T>,
  ) =>
    run(async (tx) => {
      const { userId } = await lockOwner(tx, digest(bearer), now);
      return job(tx, userId);
    });
  return {
    load: (bearer: string): Promise<unknown> =>
      owned(bearer, async (tx, userId) => {
        const row = await tx.savedChat.findFirst({
          where: { userId, expiresAt: { gt: now() } },
          select: { data: true },
        });
        return row?.data;
      }),
    save: (bearer: string, value: object) =>
      owned(bearer, async (tx, userId) => {
        const data = JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
        const expiresAt = new Date(+now() + kept);
        await tx.savedChat.upsert({
          where: { userId },
          create: { userId, data, expiresAt },
          update: { data, expiresAt },
        });
        await tx.savedChat.deleteMany({ where: { expiresAt: { lte: now() } } });
      }),
    drop: (bearer: string) =>
      owned(bearer, async (tx, userId) => {
        await tx.savedChat.deleteMany({ where: { userId } });
      }),
  };
}
