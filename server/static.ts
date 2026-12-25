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
      const page = await renderSeoPage(await readTemplate(), req.path, req.query as Record<string, any>);
      res.setHeader("Cache-Control", "no-cache, must-revalidate");
      // An old address goes to the page it is about, and one with nothing at it is a real "not found" (404)
      // with the shop's own page on it. Answering it with a plain 200 made Google list "404 Page Not Found".
      if (page.moved) return void res.redirect(301, `${page.moved}${req.originalUrl.slice(req.originalUrl.split("?")[0].length)}`);
      if (page.missing) res.status(404).setHeader("X-Robots-Tag", "noindex, follow");
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.send(page.html);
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

  // The home page's own file ("/index.html") is the home page, not a second one: the app has no such page and
  // drew "not found" on it.
  app.get(/^\/index\.(?:html?|php)$/i, (req, res) => res.redirect(301, `/${req.originalUrl.slice(req.path.length)}`));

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

  // An older site's address ("/shop.html") is a page's: sent on to it, or not found.
  app.get(/\.html?$/i, sendPage);

  // Only addresses of files come this far ("/wp-login.php", a picture that was deleted): there is no such file.
  // A page is let through when it could not be filled in above.
  app.use("/{*path}", (req, res) => {
    res.setHeader("Cache-Control", "no-cache, must-revalidate");
    const asked = req.originalUrl.split("?")[0];
    if (path.extname(asked) && !/\.html?$/i.test(asked)) return void res.status(404).type("text/plain").send("Not found");
    res.sendFile(path.resolve(distPath, "index.html"));
  });
}
