import { normalizePinnedAlbumIds } from "../domain/album-pins";
import type { KeyValueStorage } from "./connection-settings-store";

// Pinned albums for each Immich account on this TV, by the same scope as
// Recently Viewed (server URL plus Immich user ID, ADR 0010), so changing
// the connection or switching account never touches another account's pins.
// Up to 8 accounts are kept, the most recently changed first. Stored with a
// version; pins a newer release saved are left alone rather than replaced.

export type AlbumPinStore = {
  load(scope: string): string[];
  // False when nothing was saved: the TV refused, or a newer release's pins
  // are stored.
  save(scope: string, albumIds: string[]): boolean;
};

const storageKey = "immich-tv.album-pins";
export const albumPinsVersion = 1;
export const albumPinScopeLimit = 8;

type StoredScope = { albumIds: string[]; scope: string };

export function createLocalAlbumPinStore(storage: KeyValueStorage): AlbumPinStore {
  function read(): { newer: boolean; scopes: StoredScope[] } {
    const raw = storage.getItem(storageKey);

    if (!raw) {
      return { newer: false, scopes: [] };
    }

    try {
      const data = JSON.parse(raw) as { scopes?: unknown; version?: unknown };

      if (typeof data.version === "number" && data.version > albumPinsVersion) {
        return { newer: true, scopes: [] };
      }

      if (data.version !== albumPinsVersion || !Array.isArray(data.scopes)) {
        return { newer: false, scopes: [] };
      }

      const scopes: StoredScope[] = [];

      data.scopes.forEach((item: unknown) => {
        const stored = item as { albumIds?: unknown; scope?: unknown } | null;

        if (
          stored &&
          typeof stored.scope === "string" &&
          !scopes.some((known) => known.scope === stored.scope)
        ) {
          scopes.push({ albumIds: normalizePinnedAlbumIds(stored.albumIds), scope: stored.scope });
        }
      });

      return { newer: false, scopes };
    } catch {
      return { newer: false, scopes: [] };
    }
  }

  return {
    load(scope) {
      return read().scopes.find((stored) => stored.scope === scope)?.albumIds ?? [];
    },
    save(scope, albumIds) {
      const stored = read();

      if (stored.newer) {
        return false;
      }

      const scopes = [{ albumIds: normalizePinnedAlbumIds(albumIds), scope }]
        .concat(stored.scopes.filter((other) => other.scope !== scope))
        .slice(0, albumPinScopeLimit);

      try {
        storage.setItem(storageKey, JSON.stringify({ scopes, version: albumPinsVersion }));
        return true;
      } catch {
        return false;
      }
    }
  };
}
