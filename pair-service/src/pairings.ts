import { createPairingCode, createSecret } from "./codes.ts";

// Pairings in progress, kept in memory only: a restart forgets them, and a
// TV simply starts again. Nothing is written to disk.

// How long a TV has to be paired once it shows its code.
export const pairingLifetimeMs = 10 * 60 * 1000;
// How long an approved pairing waits for its TV to collect the key.
export const approvedLifetimeMs = 2 * 60 * 1000;
// Pairings waiting at once; more are refused until some expire.
export const maxOpenPairings = 200;

export type PairingResult = {
  apiKey: string;
  serverUrl: string;
  userName: string;
};

type Pairing = {
  code: string;
  deviceName: string;
  expiresAt: number;
  linkToken: string;
  pollSecret: string;
  result: PairingResult | null;
};

export type CreatedPairing = {
  code: string;
  expiresAt: number;
  linkToken: string;
  pollSecret: string;
};

export type PairingLink = { code: string; deviceName: string };

export type PollResult =
  { status: "approved"; result: PairingResult } | { status: "waiting" } | null;

export type PairingStore = {
  // Records a result for a waiting pairing; false when it's gone or done.
  approve(link: PairingLookup, result: PairingResult): boolean;
  create(deviceName: string): CreatedPairing | null;
  find(link: PairingLookup): PairingLink | null;
  // The TV's check: the result once (then the pairing is gone), waiting, or
  // null for an unknown or expired pairing.
  poll(pollSecret: string): PollResult;
  size(): number;
};

export type PairingLookup = { code: string } | { linkToken: string };

export function createPairingStore(now: () => number = Date.now): PairingStore {
  const pairings: Pairing[] = [];

  function removeExpired(): void {
    const time = now();

    for (let index = pairings.length - 1; index >= 0; index -= 1) {
      if (pairings[index]!.expiresAt <= time) {
        pairings.splice(index, 1);
      }
    }
  }

  function lookup(link: PairingLookup): Pairing | null {
    removeExpired();

    return (
      pairings.find((pairing) =>
        "code" in link ? pairing.code === link.code : pairing.linkToken === link.linkToken
      ) ?? null
    );
  }

  return {
    approve(link, result) {
      const pairing = lookup(link);

      if (!pairing || pairing.result) {
        return false;
      }

      pairing.result = result;
      pairing.expiresAt = Math.min(pairing.expiresAt, now() + approvedLifetimeMs);
      return true;
    },
    create(deviceName) {
      removeExpired();

      if (pairings.length >= maxOpenPairings) {
        return null;
      }

      let code = createPairingCode();

      while (pairings.some((pairing) => pairing.code === code)) {
        code = createPairingCode();
      }

      const pairing: Pairing = {
        code,
        deviceName,
        expiresAt: now() + pairingLifetimeMs,
        linkToken: createSecret(),
        pollSecret: createSecret(),
        result: null
      };

      pairings.push(pairing);

      return {
        code: pairing.code,
        expiresAt: pairing.expiresAt,
        linkToken: pairing.linkToken,
        pollSecret: pairing.pollSecret
      };
    },
    find(link) {
      const pairing = lookup(link);

      return pairing && !pairing.result
        ? { code: pairing.code, deviceName: pairing.deviceName }
        : null;
    },
    poll(pollSecret) {
      removeExpired();

      const index = pairings.findIndex((pairing) => pairing.pollSecret === pollSecret);
      const pairing = pairings[index];

      if (!pairing) {
        return null;
      }

      if (!pairing.result) {
        return { status: "waiting" };
      }

      pairings.splice(index, 1);
      return { result: pairing.result, status: "approved" };
    },
    size() {
      removeExpired();
      return pairings.length;
    }
  };
}
