import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanDeviceName, createRequestHandler, type PairServiceDeps } from "./app.ts";
import { readConfig } from "./config.ts";
import { ImmichError, type ImmichClient } from "./immich.ts";
import { createPairingStore } from "./pairings.ts";
import { tvApiKeyPermissions } from "./permissions.ts";
import { createRateLimiter } from "./rate-limit.ts";

let server: Server | null = null;

afterEach(async () => {
  await new Promise((done) => server?.close(done) ?? done(undefined));
  server = null;
});

function fakeImmich(): ImmichClient & { [K in keyof ImmichClient]: ReturnType<typeof vi.fn> } {
  return {
    createApiKey: vi.fn(async () => "new-tv-key"),
    login: vi.fn(async (email: string, password: string) =>
      email === "sam@example.com" && password === "right"
        ? { accessToken: "session", name: "Sam" }
        : null
    ),
    logout: vi.fn(async () => undefined),
    readKeyOwner: vi.fn(async (apiKey: string) =>
      apiKey === "pasted-key" ? { name: "Alex" } : null
    )
  };
}

async function start(overrides: Partial<PairServiceDeps> = {}) {
  const immich = fakeImmich();
  const deps: PairServiceDeps = {
    approveLimiter: createRateLimiter(100, 60_000),
    config: readConfig({
      IMMICH_URL: "http://immich_server:2283",
      PUBLIC_IMMICH_URL: "https://photos.example",
      TRUST_PROXY: "true"
    }),
    createLimiter: createRateLimiter(100, 60_000),
    files: {
      "index.html": { body: "<h1>Pair</h1>", contentType: "text/html; charset=utf-8" },
      "pair.js": { body: "// js", contentType: "text/javascript; charset=utf-8" }
    },
    immich,
    linkLimiter: createRateLimiter(100, 60_000),
    pairings: createPairingStore(),
    ...overrides
  };
  const handler = createRequestHandler(deps);

  server = createServer((request, response) => void handler(request, response));
  await new Promise<void>((done) => server!.listen(0, "127.0.0.1", done));

  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/tv-pair`;
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}/${path}`, {
      body: JSON.stringify(body),
      headers: { "content-type": "application/json", ...headers },
      method: "POST"
    });

  return { base, deps, immich, post };
}

describe("pairing service", () => {
  it("pairs a TV after its owner signs in, with a read-only key, once", async () => {
    const { immich, post } = await start();

    const started = await post("api/pairings", { deviceName: "Lounge" });
    expect(started.status).toBe(201);
    expect(started.headers.get("access-control-allow-origin")).toBe("*");
    const pairing = (await started.json()) as Record<string, string>;
    expect(pairing.pairUrl).toMatch(/^https:\/\/photos\.example\/tv-pair\/#t=[\w-]{43}$/);
    expect(pairing.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    const waiting = await post("api/pairings/poll", { pollSecret: pairing.pollSecret });
    expect(await waiting.json()).toEqual({ status: "waiting" });

    // The phone opens the QR link and sees which TV it is pairing.
    const token = pairing.pairUrl!.split("#t=")[1];
    const link = await post("api/link", { token });
    expect(await link.json()).toEqual({ code: pairing.code, deviceName: "Lounge" });

    const approved = await post("api/approve", {
      email: "sam@example.com",
      password: "right",
      token
    });
    expect(await approved.json()).toEqual({ deviceName: "Lounge", userName: "Sam" });
    expect(immich.createApiKey).toHaveBeenCalledWith(
      "session",
      "Immich TV – Lounge",
      tvApiKeyPermissions
    );
    expect(immich.logout).toHaveBeenCalledWith("session");

    const collected = await post("api/pairings/poll", { pollSecret: pairing.pollSecret });
    expect(await collected.json()).toEqual({
      apiKey: "new-tv-key",
      serverUrl: "https://photos.example",
      status: "approved",
      userName: "Sam"
    });

    const again = await post("api/pairings/poll", { pollSecret: pairing.pollSecret });
    expect(again.status).toBe(404);
  });

  it("pairs from a typed code with a pasted API key, without creating a key", async () => {
    const { immich, post } = await start();
    const pairing = (await (await post("api/pairings", {})).json()) as Record<string, string>;
    const typed = pairing.code!.toLowerCase().replace("-", " ");

    expect(await (await post("api/link", { code: typed })).json()).toMatchObject({
      deviceName: "Samsung TV"
    });

    const wrongKey = await post("api/approve", { apiKey: "nope", code: typed });
    expect(wrongKey.status).toBe(400);
    expect(((await wrongKey.json()) as { error: string }).error).toContain("API key");

    const approved = await post("api/approve", { apiKey: "pasted-key", code: typed });
    expect(await approved.json()).toEqual({ deviceName: "Samsung TV", userName: "Alex" });
    expect(immich.createApiKey).not.toHaveBeenCalled();
    expect(immich.login).not.toHaveBeenCalled();

    const collected = await post("api/pairings/poll", { pollSecret: pairing.pollSecret });
    expect(await collected.json()).toMatchObject({ apiKey: "pasted-key", userName: "Alex" });
  });

  it("explains a refused sign-in, and keeps the pairing open to try again", async () => {
    const { immich, post } = await start();
    const pairing = (await (await post("api/pairings", { deviceName: "Lounge" })).json()) as Record<
      string,
      string
    >;

    const refused = await post("api/approve", {
      code: pairing.code,
      email: "sam@example.com",
      password: "wrong"
    });
    expect(refused.status).toBe(401);
    expect(((await refused.json()) as { error: string }).error).toContain("email and password");
    expect(immich.createApiKey).not.toHaveBeenCalled();

    const missing = await post("api/approve", { code: pairing.code, email: "sam@example.com" });
    expect(missing.status).toBe(400);

    const retried = await post("api/approve", {
      code: pairing.code,
      email: "sam@example.com",
      password: "right"
    });
    expect(retried.status).toBe(200);
  });

  it("signs out of Immich even when it refuses to create the key", async () => {
    const { immich, post } = await start();
    immich.createApiKey.mockRejectedValueOnce(
      new ImmichError("Immich refused to create the key (403).")
    );
    const pairing = (await (await post("api/pairings", {})).json()) as Record<string, string>;

    const failed = await post("api/approve", {
      code: pairing.code,
      email: "sam@example.com",
      password: "right"
    });
    expect(failed.status).toBe(502);
    expect(immich.logout).toHaveBeenCalledWith("session");
  });

  it("reports unknown and finished pairings", async () => {
    const { post } = await start();

    expect((await post("api/link", { code: "AAAA-AAAA" })).status).toBe(404);
    expect((await post("api/link", { token: "unknown" })).status).toBe(404);
    expect((await post("api/approve", { apiKey: "pasted-key", code: "AAAA-AAAA" })).status).toBe(
      404
    );
    expect((await post("api/pairings/poll", { pollSecret: "unknown" })).status).toBe(404);
    expect((await post("api/pairings/poll", {})).status).toBe(404);
  });

  it("limits attempts per client, reading the address the proxy added last", async () => {
    const { post } = await start({ linkLimiter: createRateLimiter(2, 60_000) });
    const from = (address: string) => ({ "x-forwarded-for": `203.0.113.9, ${address}` });

    expect((await post("api/link", { code: "AAAA-AAAA" }, from("198.51.100.1"))).status).toBe(404);
    expect((await post("api/link", { code: "AAAA-AAAA" }, from("198.51.100.1"))).status).toBe(404);
    expect((await post("api/link", { code: "AAAA-AAAA" }, from("198.51.100.1"))).status).toBe(429);
    expect((await post("api/link", { code: "AAAA-AAAA" }, from("198.51.100.2"))).status).toBe(404);
  });

  it("refuses new pairings beyond the limit", async () => {
    const { post } = await start({ createLimiter: createRateLimiter(1, 60_000) });

    expect((await post("api/pairings", {})).status).toBe(201);
    expect((await post("api/pairings", {})).status).toBe(429);
  });

  it("answers the TV's preflight and info, and serves the page with strict headers", async () => {
    const { base } = await start();

    const preflight = await fetch(`${base}/api/pairings`, { method: "OPTIONS" });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-methods")).toContain("POST");

    const info = await fetch(`${base}/api/info`);
    expect(await info.json()).toEqual({ protocol: 1, service: "immich-tv-pair" });

    const page = await fetch(`${base}/`);
    expect(await page.text()).toBe("<h1>Pair</h1>");
    expect(page.headers.get("content-security-policy")).toContain("script-src 'self'");
    expect(page.headers.get("cache-control")).toBe("no-store");

    // The phone's calls are same-origin only.
    const link = await fetch(`${base}/api/link`, { method: "OPTIONS" });
    expect(link.headers.get("access-control-allow-origin")).toBeNull();

    const bare = await fetch(base, { redirect: "manual" });
    expect(bare.status).toBe(308);
    expect(bare.headers.get("location")).toBe("/tv-pair/");

    expect((await fetch(`${base}/missing.js`)).status).toBe(404);
    expect((await fetch(base.replace("/tv-pair", "/other"))).status).toBe(404);
  });

  it("only takes small JSON objects", async () => {
    const { base, post } = await start();

    const form = await fetch(`${base}/api/pairings`, {
      body: "deviceName=Lounge",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      method: "POST"
    });
    expect(form.status).toBe(415);
    expect((await post("api/pairings", [1, 2])).status).toBe(400);
    expect((await post("api/pairings", { deviceName: "x".repeat(10_000) })).status).toBe(413);
  });
});

describe("device names", () => {
  it("keeps a short, printable name for the API key", () => {
    expect(cleanDeviceName("  Lounge\u0007 ")).toBe("Lounge");
    expect(cleanDeviceName("x".repeat(60))).toHaveLength(40);
    expect(cleanDeviceName(42)).toBe("Samsung TV");
    expect(cleanDeviceName("")).toBe("Samsung TV");
  });
});
