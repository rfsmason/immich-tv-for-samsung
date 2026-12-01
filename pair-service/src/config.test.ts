import { describe, expect, it } from "vitest";
import { readConfig } from "./config.ts";
import { createRateLimiter } from "./rate-limit.ts";

describe("config", () => {
  it("reads the addresses and defaults the rest", () => {
    expect(
      readConfig({
        IMMICH_URL: "http://immich_server:2283/",
        PUBLIC_IMMICH_URL: "https://photos.example"
      })
    ).toEqual({
      basePath: "/tv-pair",
      immichUrl: "http://immich_server:2283",
      port: 3000,
      publicImmichUrl: "https://photos.example",
      publicPairUrl: "https://photos.example/tv-pair",
      trustProxy: false
    });
  });

  it("takes a base path, port, pairing address and proxy setting", () => {
    const config = readConfig({
      BASE_PATH: "/pair/",
      IMMICH_URL: "http://immich:2283",
      PORT: "8080",
      PUBLIC_IMMICH_URL: "https://photos.example",
      PUBLIC_PAIR_URL: "https://pair.example/",
      TRUST_PROXY: "true"
    });

    expect(config).toMatchObject({
      basePath: "/pair",
      port: 8080,
      publicPairUrl: "https://pair.example",
      trustProxy: true
    });
  });

  it("refuses missing or unusable settings", () => {
    expect(() => readConfig({ PUBLIC_IMMICH_URL: "https://photos.example" })).toThrow("IMMICH_URL");
    expect(() =>
      readConfig({ IMMICH_URL: "immich:2283", PUBLIC_IMMICH_URL: "https://p.example" })
    ).toThrow("http");
    expect(() =>
      readConfig({ IMMICH_URL: "http://i", PUBLIC_IMMICH_URL: "https://p.example", PORT: "x" })
    ).toThrow("PORT");
    expect(() =>
      readConfig({
        BASE_PATH: "tv pair",
        IMMICH_URL: "http://i",
        PUBLIC_IMMICH_URL: "https://p.example"
      })
    ).toThrow("BASE_PATH");
  });
});

describe("rate limiter", () => {
  it("allows a number of attempts per window and per client", () => {
    let time = 0;
    const limiter = createRateLimiter(2, 1000, () => time);

    expect(limiter.take("a")).toBe(true);
    expect(limiter.take("a")).toBe(true);
    expect(limiter.take("a")).toBe(false);
    expect(limiter.take("b")).toBe(true);

    time = 1000;
    expect(limiter.take("a")).toBe(true);
  });
});
