import express, { Router } from "express";
import { join } from "node:path";

/** The built React app. API and MCP paths never fall back to the page. */
export function frontend(root: string) {
  const router = Router();
  const page = join(root, "index.html");
  router.use((req, res, next) => {
    if (
      !["GET", "HEAD"].includes(req.method) ||
      /^\/(api|mcp)(\/|$)/i.test(req.path)
    ) {
      next("router");
      return;
    }
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin",
      "Content-Security-Policy": "frame-ancestors 'none'",
    });
    next();
  });
  // Vite puts a content hash in every name under /assets.
  router.use(
    "/assets",
    express.static(join(root, "assets"), {
      index: false,
      setHeaders: (res) =>
        res.set("Cache-Control", "public, max-age=31536000, immutable"),
    }),
  );
  router.use(express.static(root));
  router.get("/{*path}", (req, res, next) => {
    // A name with an extension or a leading dot is a missing file, not a page.
    if (/(^|\/)[^/]*\.[^/]*$/.test(req.path) || !req.accepts("html")) next();
    else
      res.sendFile(page, (error) => {
        if (error && !res.headersSent) next();
      });
  });
  return router;
}
