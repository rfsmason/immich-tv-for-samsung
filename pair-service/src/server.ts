import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequestHandler, type StaticFile } from "./app.ts";
import { readConfig } from "./config.ts";
import { createImmichClient } from "./immich.ts";
import { createPairingStore } from "./pairings.ts";
import { createRateLimiter } from "./rate-limit.ts";

// Starts the pairing service (README.md). Run with Node 22.18 or later,
// which runs TypeScript directly.

const config = readConfig(process.env);
const publicDir = new URL("../public/", import.meta.url);
const files: Record<string, StaticFile> = {
  "index.html": {
    body: readFileSync(new URL("index.html", publicDir)),
    contentType: "text/html; charset=utf-8"
  },
  "pair.css": {
    body: readFileSync(new URL("pair.css", publicDir)),
    contentType: "text/css; charset=utf-8"
  },
  "pair.js": {
    body: readFileSync(new URL("pair.js", publicDir)),
    contentType: "text/javascript; charset=utf-8"
  }
};
const minute = 60 * 1000;

const handler = createRequestHandler({
  approveLimiter: createRateLimiter(10, 10 * minute),
  config,
  createLimiter: createRateLimiter(30, 10 * minute),
  files,
  immich: createImmichClient(config.immichUrl),
  linkLimiter: createRateLimiter(30, 10 * minute),
  log: (message) => console.log(`${new Date().toISOString()} ${message}`),
  pairings: createPairingStore()
});

const server = createServer((request, response) => {
  void handler(request, response);
});

server.listen(config.port, () => {
  console.log(`immich-tv-pair listening on ${config.port}, at ${config.publicPairUrl}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
