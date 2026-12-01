import type { IncomingMessage, ServerResponse } from "node:http";
import { normalizePairingCode } from "./codes.ts";
import type { PairServiceConfig } from "./config.ts";
import { ImmichError, type ImmichClient } from "./immich.ts";
import type { PairingLookup, PairingStore } from "./pairings.ts";
import { tvApiKeyPermissions } from "./permissions.ts";
import type { RateLimiter } from "./rate-limit.ts";

// The service's HTTP interface, all under the base path (README.md,
// "Protocol"):
//
// TV (cross-origin, no cookies):
//   GET  api/info            → which service and protocol this is
//   POST api/pairings        → a new pairing: poll secret, code, QR address
//   POST api/pairings/poll   → waiting, or the key once, or 404 when gone
// Phone (same origin, JSON only):
//   GET  /                   → the pairing page
//   POST api/link            → the TV's name and code for a link or code
//   POST api/approve         → sign in, or give a key, to pair that TV

export const protocolVersion = 1;

export type StaticFile = { body: Buffer | string; contentType: string };

export type PairServiceDeps = {
  approveLimiter: RateLimiter;
  config: PairServiceConfig;
  createLimiter: RateLimiter;
  files: Record<string, StaticFile>;
  immich: ImmichClient;
  linkLimiter: RateLimiter;
  log?: (message: string) => void;
  pairings: PairingStore;
};

const maxBodyBytes = 8 * 1024;
const pollIntervalSeconds = 2;

class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function createRequestHandler(deps: PairServiceDeps) {
  const { basePath } = deps.config;
  const log = deps.log ?? (() => undefined);

  return async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    try {
      const url = new URL(request.url ?? "/", "http://service");
      const path = url.pathname;

      if (path === basePath) {
        response.writeHead(308, { location: `${basePath}/` }).end();
        return;
      }

      if (!path.startsWith(`${basePath}/`)) {
        throw new HttpError(404, "Not found.");
      }

      const route = path.slice(basePath.length + 1);

      if (route.startsWith("api/")) {
        await handleApi(route.slice(4), request, response);
        return;
      }

      if (request.method !== "GET" && request.method !== "HEAD") {
        throw new HttpError(405, "Method not allowed.");
      }

      const file = deps.files[route === "" ? "index.html" : route];

      if (!file) {
        throw new HttpError(404, "Not found.");
      }

      response.writeHead(200, { ...pageHeaders, "content-type": file.contentType });
      response.end(request.method === "HEAD" ? undefined : file.body);
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      const message = error instanceof HttpError ? error.message : "Something went wrong.";

      if (status === 500) {
        log(`error: ${error instanceof Error ? error.name : "unknown"}`);
      }

      if (!response.headersSent) {
        sendJson(response, status, { error: message });
      }
    }
  };

  async function handleApi(
    route: string,
    request: IncomingMessage,
    response: ServerResponse
  ): Promise<void> {
    const forTv = route === "info" || route === "pairings" || route === "pairings/poll";

    if (forTv) {
      for (const [name, value] of Object.entries(corsHeaders)) {
        response.setHeader(name, value);
      }

      if (request.method === "OPTIONS") {
        response.writeHead(204).end();
        return;
      }
    }

    if (route === "info" && request.method === "GET") {
      sendJson(response, 200, { protocol: protocolVersion, service: "immich-tv-pair" });
      return;
    }

    if (request.method !== "POST") {
      throw new HttpError(
        forTv || route === "link" || route === "approve" ? 405 : 404,
        "Not found."
      );
    }

    const client = readClientAddress(request, deps.config.trustProxy);

    switch (route) {
      case "pairings":
        return createPairing(await readBody(request), client, response);
      case "pairings/poll":
        return pollPairing(await readBody(request), response);
      case "link":
        return findLink(await readBody(request), client, response);
      case "approve":
        return approve(await readBody(request), client, response);
      default:
        throw new HttpError(404, "Not found.");
    }
  }

  function createPairing(
    body: Record<string, unknown>,
    client: string,
    response: ServerResponse
  ): void {
    if (!deps.createLimiter.take(client)) {
      throw new HttpError(429, "Too many pairings started. Try again in a few minutes.");
    }

    const deviceName = cleanDeviceName(body.deviceName);
    const pairing = deps.pairings.create(deviceName);

    if (!pairing) {
      throw new HttpError(503, "Too many pairings are waiting. Try again in a few minutes.");
    }

    log("pairing started");
    sendJson(response, 201, {
      code: pairing.code,
      expiresAt: new Date(pairing.expiresAt).toISOString(),
      pairUrl: `${deps.config.publicPairUrl}/#t=${pairing.linkToken}`,
      pollIntervalSeconds,
      pollSecret: pairing.pollSecret
    });
  }

  function pollPairing(body: Record<string, unknown>, response: ServerResponse): void {
    const pollSecret = readString(body.pollSecret, 200);
    const result = pollSecret ? deps.pairings.poll(pollSecret) : null;

    if (!result) {
      sendJson(response, 404, { status: "expired" });
      return;
    }

    if (result.status === "waiting") {
      sendJson(response, 200, { status: "waiting" });
      return;
    }

    log("pairing collected");
    sendJson(response, 200, {
      apiKey: result.result.apiKey,
      serverUrl: result.result.serverUrl,
      status: "approved",
      userName: result.result.userName
    });
  }

  function findLink(body: Record<string, unknown>, client: string, response: ServerResponse): void {
    const link = readLookup(body);

    if (!deps.linkLimiter.take(client)) {
      throw new HttpError(429, "Too many tries. Wait a few minutes and try again.");
    }

    const pairing = link ? deps.pairings.find(link) : null;

    if (!pairing) {
      throw new HttpError(
        404,
        "That code isn't waiting to pair. Check the TV, or start again there."
      );
    }

    sendJson(response, 200, pairing);
  }

  async function approve(
    body: Record<string, unknown>,
    client: string,
    response: ServerResponse
  ): Promise<void> {
    const link = readLookup(body);

    if (!deps.approveLimiter.take(client)) {
      throw new HttpError(429, "Too many tries. Wait a few minutes and try again.");
    }

    const pairing = link ? deps.pairings.find(link) : null;

    if (!link || !pairing) {
      throw new HttpError(404, "That pairing has expired. Start again on the TV.");
    }

    const pastedKey = readString(body.apiKey, 200);
    const result = pastedKey
      ? await approveWithKey(pastedKey)
      : await approveWithPassword(body, pairing.deviceName);

    if (!deps.pairings.approve(link, { ...result, serverUrl: deps.config.publicImmichUrl })) {
      throw new HttpError(404, "That pairing has expired. Start again on the TV.");
    }

    log("pairing approved");
    sendJson(response, 200, { deviceName: pairing.deviceName, userName: result.userName });
  }

  async function approveWithKey(apiKey: string): Promise<{ apiKey: string; userName: string }> {
    const owner = await callImmich(() => deps.immich.readKeyOwner(apiKey));

    if (!owner) {
      throw new HttpError(
        400,
        "Immich didn't accept that API key. Check it, and that it has the user.read permission."
      );
    }

    return { apiKey, userName: owner.name };
  }

  async function approveWithPassword(
    body: Record<string, unknown>,
    deviceName: string
  ): Promise<{ apiKey: string; userName: string }> {
    const email = readString(body.email, 320);
    const password = readString(body.password, 1024);

    if (!email || !password) {
      throw new HttpError(400, "Enter your Immich email and password.");
    }

    const session = await callImmich(() => deps.immich.login(email, password));

    if (!session) {
      throw new HttpError(
        401,
        "Immich didn't accept that email and password. If you sign in to Immich another way, use an API key instead."
      );
    }

    try {
      const apiKey = await callImmich(() =>
        deps.immich.createApiKey(
          session.accessToken,
          `Immich TV – ${deviceName}`,
          tvApiKeyPermissions
        )
      );

      return { apiKey, userName: session.name };
    } finally {
      // The session was only needed to create the key.
      await deps.immich.logout(session.accessToken).catch(() => undefined);
    }
  }
}

async function callImmich<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof ImmichError) {
      throw new HttpError(502, error.message);
    }

    throw error;
  }
}

// The TV's name for the key, as shown in Immich's API key list.
export function cleanDeviceName(value: unknown): string {
  const name = typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, "").trim() : "";

  return name.slice(0, 40) || "Samsung TV";
}

function readLookup(body: Record<string, unknown>): PairingLookup | null {
  const linkToken = readString(body.token, 200);

  if (linkToken) {
    return { linkToken };
  }

  const code = normalizePairingCode(readString(body.code, 40) ?? "");

  return code ? { code } : null;
}

function readString(value: unknown, maxLength: number): string | null {
  return typeof value === "string" && value.length > 0 && value.length <= maxLength ? value : null;
}

// The client's address, for rate limits: behind a trusted reverse proxy, the
// address it added last to X-Forwarded-For.
export function readClientAddress(request: IncomingMessage, trustProxy: boolean): string {
  const forwarded = request.headers["x-forwarded-for"];
  const header = Array.isArray(forwarded) ? forwarded.join(",") : forwarded;
  const last = header?.split(",").pop()?.trim();

  return trustProxy && last ? last : (request.socket.remoteAddress ?? "unknown");
}

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  if (!String(request.headers["content-type"] ?? "").startsWith("application/json")) {
    throw new HttpError(415, "Send JSON.");
  }

  const chunks: Buffer[] = [];
  let size = 0;

  for await (const chunk of request) {
    size += (chunk as Buffer).length;

    if (size > maxBodyBytes) {
      throw new HttpError(413, "Request too large.");
    }

    chunks.push(chunk as Buffer);
  }

  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new Error("not an object");
    }

    return body as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "Send a JSON object.");
  }
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "cache-control": "no-store", "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

const corsHeaders = {
  "access-control-allow-headers": "content-type",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-origin": "*",
  "access-control-max-age": "600"
};

const pageHeaders = {
  "cache-control": "no-store",
  "content-security-policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff"
};
