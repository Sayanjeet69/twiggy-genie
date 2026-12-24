import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";

export default defineConfig(({ mode }) => ({
  root: "frontend",
  plugins: [react(), tailwind()],
  server: {
    proxy: {
      "^/api(?:/|$)":
        "http://127.0.0.1:" +
        (process.env.PORT ?? loadEnv(mode, ".", "PORT").PORT ?? 3000),
    },
  },
  build: { outDir: "../dist/web", emptyOutDir: true },
}));
