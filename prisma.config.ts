import { defineConfig } from "prisma/config";
import { loadLocal } from "./backend/local.js";
loadLocal();
export default defineConfig({
  schema: "database/schema.prisma",
  datasource: { url: process.env.DATABASE_URL_UNPOOLED },
});
