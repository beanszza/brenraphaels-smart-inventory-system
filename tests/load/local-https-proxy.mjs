/**
 * Native HTTPS runner for a local Next.js production build (`next build`) on
 * https://localhost:3003 using your existing `./certificates/localhost.pem` and
 * `./certificates/localhost-key.pem`.
 *
 * Why:
 *   - `proxy.ts` checks `request.nextUrl.origin === appOrigin()` (`https://localhost:3003`).
 *   - Running Next.js directly inside `https.createServer` makes `req.socket.encrypted === true`,
 *     so Next.js sees the real `https://localhost:3003` origin (no `untrusted_origin` error).
 *   - Runs the compiled production build (`dev: false`) with zero Vercel quota usage.
 *
 * Usage:
 *   npm run build
 *   $env:IMS_DEV_BYPASS="false"; $env:IMS_APP_URL="https://localhost:3003"
 *   node tests/load/local-https-proxy.mjs
 */

import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import { fileURLToPath } from "node:url";
import next from "next";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..");

const PORT = Number(process.env.PORT || 3003);
const HOSTNAME = "localhost";

const certPath = path.join(repoRoot, "certificates", "localhost.pem");
const keyPath = path.join(repoRoot, "certificates", "localhost-key.pem");

if (!fs.existsSync(certPath) || !fs.existsSync(keyPath)) {
  console.error(`Missing TLS certificates at ${certPath} and ${keyPath}.`);
  process.exit(1);
}

const tlsOptions = {
  cert: fs.readFileSync(certPath),
  key: fs.readFileSync(keyPath),
};

const app = next({
  dev: false,
  dir: repoRoot,
  hostname: HOSTNAME,
  port: PORT,
});
const handle = app.getRequestHandler();

await app.prepare();

https
  .createServer(tlsOptions, (req, res) => {
    handle(req, res).catch((err) => {
      console.error("Request error:", err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.end("Internal Server Error");
      }
    });
  })
  .listen(PORT, () => {
    console.log(`Production HTTPS server ready on https://${HOSTNAME}:${PORT}`);
  });
