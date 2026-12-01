import { describe, expect, it } from "vitest";
import { normalizePairingCode } from "./codes.ts";
import {
  approvedLifetimeMs,
  createPairingStore,
  maxOpenPairings,
  pairingLifetimeMs
} from "./pairings.ts";

const result = { apiKey: "key", serverUrl: "https://photos.example", userName: "Sam" };

describe("pairing store", () => {
  it("creates a pairing with a readable code and long secrets", () => {
    const store = createPairingStore(() => 0);
    const pairing = store.create("Lounge")!;

    expect(pairing.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(pairing.pollSecret.length).toBeGreaterThanOrEqual(43);
    expect(pairing.linkToken.length).toBeGreaterThanOrEqual(43);
    expect(pairing.pollSecret).not.toBe(pairing.linkToken);
    expect(pairing.expiresAt).toBe(pairingLifetimeMs);
  });

  it("finds a pairing by its link or code until it is approved", () => {
    const store = createPairingStore(() => 0);
    const pairing = store.create("Lounge")!;

    expect(store.find({ linkToken: pairing.linkToken })).toEqual({
      code: pairing.code,
      deviceName: "Lounge"
    });
    expect(store.find({ code: pairing.code })?.deviceName).toBe("Lounge");
    expect(store.find({ code: "AAAA-AAAA" })).toBeNull();
    expect(store.find({ linkToken: "wrong" })).toBeNull();

    expect(store.approve({ code: pairing.code }, result)).toBe(true);
    expect(store.find({ code: pairing.code })).toBeNull();
    expect(store.approve({ code: pairing.code }, result)).toBe(false);
  });

  it("gives the TV its result once, then forgets the pairing", () => {
    const store = createPairingStore(() => 0);
    const pairing = store.create("Lounge")!;

    expect(store.poll(pairing.pollSecret)).toEqual({ status: "waiting" });
    store.approve({ linkToken: pairing.linkToken }, result);
    expect(store.poll(pairing.pollSecret)).toEqual({ result, status: "approved" });
    expect(store.poll(pairing.pollSecret)).toBeNull();
    expect(store.size()).toBe(0);
  });

  it("expires waiting and uncollected pairings", () => {
    let time = 0;
    const store = createPairingStore(() => time);
    const waiting = store.create("Lounge")!;
    const approved = store.create("Kitchen")!;

    time = pairingLifetimeMs - approvedLifetimeMs - 1;
    store.approve({ code: approved.code }, result);
    time = pairingLifetimeMs - 1;
    expect(store.poll(waiting.pollSecret)).toEqual({ status: "waiting" });
    expect(store.size()).toBe(1);

    time = pairingLifetimeMs;
    expect(store.poll(waiting.pollSecret)).toBeNull();
    expect(store.size()).toBe(0);
  });

  it("refuses new pairings while too many are waiting", () => {
    const store = createPairingStore(() => 0);

    for (let index = 0; index < maxOpenPairings; index += 1) {
      expect(store.create("TV")).not.toBeNull();
    }

    expect(store.create("TV")).toBeNull();
  });
});

describe("pairing codes", () => {
  it("reads a typed code in any case, with or without the dash", () => {
    expect(normalizePairingCode("k7qm 4xdp")).toBe("K7QM-4XDP");
    expect(normalizePairingCode("K7QM-4XDP")).toBe("K7QM-4XDP");
    expect(normalizePairingCode("K7QM-4XD")).toBeNull();
    // 0, 1, I and O are never used.
    expect(normalizePairingCode("K7QM-4XD0")).toBeNull();
  });
});
