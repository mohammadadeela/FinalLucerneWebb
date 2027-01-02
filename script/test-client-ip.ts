// Whose request it is, whatever the request claims.   npx tsx script/test-client-ip.ts
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import http from "node:http";
import express from "express";
import { TRUSTED_PROXIES } from "../server/clientIp";

// Said once for the whole server. Said again in another file it was undone, and every visitor and till had Cloudflare's address.
const sayIt = readdirSync("server").filter((file) => file.endsWith(".ts") && readFileSync(`server/${file}`, "utf8").includes('set("trust proxy"'));
assert.deepEqual(sayIt, ["index.ts"], "only server/index.ts says whom the server believes about an address");

const app = express();
app.set("trust proxy", TRUSTED_PROXIES);
app.get("/", (req, res) => res.json({ ip: req.ip, secure: req.secure }));
const server = app.listen(0, "127.0.0.1", async () => {
  const { port } = server.address() as { port: number };
  const ask = (forwarded?: string) => new Promise<{ ip: string; secure: boolean }>((resolve, reject) => {
    http.get({ port, host: "127.0.0.1", headers: { ...(forwarded ? { "x-forwarded-for": forwarded } : {}), "x-forwarded-proto": "https" } }, (res) => {
      let body = ""; res.on("data", (d) => (body += d)); res.on("end", () => resolve(JSON.parse(body)));
    }).on("error", reject);
  });
  try {
    assert.equal((await ask("82.213.4.9")).ip, "82.213.4.9", "straight to nginx");
    assert.equal((await ask("82.213.4.9, 172.68.12.7")).ip, "82.213.4.9", "through Cloudflare");
    assert.equal((await ask("1.2.3.4, 82.213.4.9")).ip, "82.213.4.9", "an address she typed herself");
    assert.equal((await ask("1.2.3.4, 5.6.7.8, 82.213.4.9, 172.68.12.7")).ip, "82.213.4.9", "the same through Cloudflare");
    assert.equal((await ask("2a02:4780::1, 2606:4700:10::6816:1")).ip, "2a02:4780::1", "IPv6");
    assert.equal((await ask()).ip.replace("::ffff:", ""), "127.0.0.1");
    assert.equal((await ask("82.213.4.9")).secure, true, "https is still known behind the proxy");
    console.log("whose request it is: all checks passed");
  } finally {
    server.close();
  }
});
