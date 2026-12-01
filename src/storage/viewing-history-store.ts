import type { ViewingHistoryEntry } from "../domain/viewing-history";
import type { KeyValueStorage } from "./connection-settings-store";
import { readStoredVersion, storageKeys } from "./stored-value";

export type ViewingHistoryStore = {
  load(scope: string): ViewingHistoryEntry[];
  record(scope: string, entry: ViewingHistoryEntry): void;
  remove(scope: string, assetId: string): void;
};

const storageKey = storageKeys.viewingHistory;
const viewingHistoryVersion = 2;
export const viewingHistoryLimit = 50;
// Accounts (server and user) whose history is kept, most recently used first,
// so switching accounts (#17) doesn't lose the other's Recently Viewed.
export const viewingHistoryScopeLimit = 8;

type StoredScope = { entries: unknown; scope: string };

export function createLocalViewingHistoryStore(storage: KeyValueStorage): ViewingHistoryStore {
  // History a newer release saved is left alone rather than replaced: it
  // reads as empty here, and comes back when that release does (ADR 0025).
  function isNewer(): boolean {
    const raw = storage.getItem(storageKey);
    if (!raw) return false;
    try {
      return readStoredVersion(JSON.parse(raw) as Record<string, unknown>) > viewingHistoryVersion;
    } catch {
      return false;
    }
  }
  // Version 1 kept one account's history; version 2 keeps several. A
  // version 1 file is read as version 2 with that one account.
  function readScopes(): StoredScope[] {
    const raw = storage.getItem(storageKey);
    if (!raw) return [];
    try {
      const data = JSON.parse(raw) as {
        version?: unknown;
        scope?: unknown;
        entries?: unknown;
        scopes?: unknown;
      };
      if (data.version === 1 && typeof data.scope === "string") {
        return [{ entries: data.entries, scope: data.scope }];
      }
      if (data.version !== viewingHistoryVersion || !Array.isArray(data.scopes)) return [];
      return data.scopes.filter((item: unknown): item is StoredScope =>
        Boolean(item && typeof (item as StoredScope).scope === "string")
      );
    } catch {
      return [];
    }
  }
  function load(scope: string): ViewingHistoryEntry[] {
    const entries = readScopes().find((item) => item.scope === scope)?.entries;
    if (!Array.isArray(entries)) return [];
    const seen = new Set<string>();
    return entries
      .filter((entry: unknown): entry is ViewingHistoryEntry => {
        if (!isEntry(entry) || seen.has(entry.assetId)) return false;
        seen.add(entry.assetId);
        return true;
      })
      .slice(0, viewingHistoryLimit);
  }
  function save(scope: string, entries: ViewingHistoryEntry[]): void {
    if (isNewer()) return;
    const scopes = [{ entries, scope }]
      .concat(
        readScopes().filter((item) => item.scope !== scope) as {
          entries: ViewingHistoryEntry[];
          scope: string;
        }[]
      )
      .slice(0, viewingHistoryScopeLimit);
    storage.setItem(storageKey, JSON.stringify({ version: viewingHistoryVersion, scopes }));
  }
  return {
    load,
    record(scope, entry) {
      save(
        scope,
        [entry, ...load(scope).filter((item) => item.assetId !== entry.assetId)].slice(
          0,
          viewingHistoryLimit
        )
      );
    },
    remove(scope, assetId) {
      save(
        scope,
        load(scope).filter((entry) => entry.assetId !== assetId)
      );
    }
  };
}

function isEntry(value: unknown): value is ViewingHistoryEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<ViewingHistoryEntry>;
  const source = entry.source;
  return (
    typeof entry.assetId === "string" &&
    entry.assetId.length > 0 &&
    typeof entry.viewedAt === "number" &&
    Number.isFinite(entry.viewedAt) &&
    entry.viewedAt >= 0 &&
    Boolean(
      source &&
      (source.kind === "album" ||
        source.kind === "photos" ||
        source.kind === "collection" ||
        source.kind === "library" ||
        source.kind === "memory" ||
        source.kind === "person" ||
        source.kind === "search") &&
      typeof source.id === "string" &&
      typeof source.title === "string"
    )
  );
}
