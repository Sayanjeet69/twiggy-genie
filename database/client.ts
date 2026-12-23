import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/client.js";
export function createDatabase(connectionString: string) {
  const url = new URL(connectionString);
  url.searchParams.set("sslmode", "verify-full");
  const adapter = new PrismaPg({
    connectionString: url.href,
    max: 5,
    connectionTimeoutMillis: 5000,
    query_timeout: 5000,
    enableChannelBinding: true,
  });
  return new PrismaClient({ adapter });
}
