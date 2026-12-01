import type { Album } from "../domain/album";
import { isAlbumPinned, keepPinsForAlbums, maxPinnedAlbums } from "../domain/album-pins";
import type { ConnectionSettings } from "../domain/connection";
import type { AlbumPinStore } from "../storage/album-pin-store";
import type { ConnectionSettingsStore } from "../storage/connection-settings-store";
import { isSameConnection, type AccountIdentity } from "./account-identity";

// The pins of the Immich account in use. The screens call identify() as an
// album list or album loads; until it has found the account, there are no
// pins to show and pinning says why.

export type PinResult = "pinned" | "unpinned" | "full" | "unknown-account" | "not-saved";

export type AlbumPins = {
  // Finds the account in use; false when Immich didn't say who it is.
  identify(): Promise<boolean>;
  // Keeps only the pins of albums in the account's library, as it just
  // loaded, and returns them. Other accounts' pins are untouched.
  keepFor(albums: readonly Album[]): string[];
  load(): string[];
  toggle(albumId: string): PinResult;
};

export function createAlbumPins(options: {
  connections: ConnectionSettingsStore;
  identity: AccountIdentity;
  store: AlbumPinStore;
}): AlbumPins {
  let known: { scope: string; settings: ConnectionSettings } | null = null;

  function readConnection(): ConnectionSettings | null {
    try {
      return options.connections.load();
    } catch {
      return null;
    }
  }

  // The account found last, while the connection is still the one it was
  // found for.
  function currentScope(): string | null {
    const settings = readConnection();

    return known && settings && isSameConnection(settings, known.settings) ? known.scope : null;
  }

  return {
    async identify() {
      const settings = readConnection();

      if (!settings) {
        known = null;
        return false;
      }

      try {
        known = { scope: await options.identity.scope(settings), settings };
        return true;
      } catch {
        if (known && isSameConnection(known.settings, settings)) {
          known = null;
        }
        return false;
      }
    },
    keepFor(albums) {
      const scope = currentScope();

      if (!scope) {
        return [];
      }

      const saved = options.store.load(scope);
      const kept = keepPinsForAlbums(saved, albums);

      if (kept.length !== saved.length) {
        options.store.save(scope, kept);
      }

      return kept;
    },
    load() {
      const scope = currentScope();

      return scope ? options.store.load(scope) : [];
    },
    toggle(albumId) {
      const scope = currentScope();

      if (!scope) {
        return "unknown-account";
      }

      const saved = options.store.load(scope);
      const pinned = isAlbumPinned(saved, albumId);

      if (!pinned && saved.length >= maxPinnedAlbums) {
        return "full";
      }

      const next = pinned ? saved.filter((id) => id !== albumId) : saved.concat(albumId);

      if (!options.store.save(scope, next)) {
        return "not-saved";
      }

      return pinned ? "unpinned" : "pinned";
    }
  };
}
