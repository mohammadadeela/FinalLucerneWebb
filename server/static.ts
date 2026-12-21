import express, { type Express } from "express";
import fs from "fs";
import path from "path";
import { renderSeoPage } from "./seo";

export function serveStatic(app: Express) {
  const distPath = path.resolve(__dirname, "public");
  if (!fs.existsSync(distPath)) {
    throw new Error(
      `Could not find the build directory: ${distPath}, make sure to build the client first`,
    );
  }

  // ── Every shop page: its own title, description, structured data and a plain-HTML
  // copy of its content ──────────────────────────────────────────────────────────
  // Search engines' first pass, AI assistants (ChatGPT, Perplexity, Claude, Gemini) and
  // link previews (WhatsApp, Facebook) read the raw HTML and don't run the app's
  // JavaScript, so this has to happen server-side before the file is sent — see server/seo.ts.
  const indexFile = path.resolve(distPath, "index.html");
  let template: { mtimeMs: number; html: string } | null = null;
  const readTemplate = async (): Promise<string> => {
    const stat = await fs.promises.stat(indexFile);
    if (!template || template.mtimeMs !== stat.mtimeMs) {
      template = { mtimeMs: stat.mtimeMs, html: await fs.promises.readFile(indexFile, "utf-8") };
    }
    return template.html;
  };
  const sendPage = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    try {
      const html = await renderSeoPage(await readTemplate(), req.path, req.query as Record<string, any>);
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, must-revalidate");
      res.send(html);
    } catch (err) {
      console.error("[seo] Failed to render page:", err);
      next(); // fall back to the default index.html rather than erroring the page
    }
  };
  // Addresses without a file extension are pages of the app (files fall through to express.static).
  app.get("/{*path}", (req, res, next) => {
    if (path.extname(req.path) || req.path.startsWith("/api/") || req.path.startsWith("/pm/")) return next();
    return sendPage(req, res, next);
  });

  // Long-term cache for hashed/fingerprinted bundles in /assets, no cache for HTML
  app.use(
    express.static(distPath, {
      etag: true,
      lastModified: true,
      setHeaders: (res, filePath) => {
        if (/\.html?$/i.test(filePath)) {
          res.setHeader("Cache-Control", "no-cache, must-revalidate");
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          // Vite emits content-hashed filenames under /assets — safe to cache forever
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        } else if (/\.(?:png|jpe?g|webp|avif|gif|svg|ico|mp4|webm|woff2?|ttf|otf)$/i.test(filePath)) {
          res.setHeader("Cache-Control", "public, max-age=2592000");
        } else {
          res.setHeader("Cache-Control", "public, max-age=3600");
        }
      },
    }),
  );

  // fall through to index.html if the file doesn't exist
  app.use("/{*path}", (_req, res) => {
    res.setHeader("Cache-Control", "no-cache, must-revalidate");
    res.sendFile(path.resolve(distPath, "index.html"));
  });
}
