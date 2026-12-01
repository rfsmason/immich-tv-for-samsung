import type { ConnectionSettings } from "../domain/connection";
import { normalizeConnectionSettings } from "../utils/url";
import { storageKeys } from "./stored-value";

export type KeyValueStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  // Optional, so simple test doubles needn't have it; Reset this TV falls
  // back to writing an empty value.
  removeItem?(key: string): void;
};

export type ConnectionSettingsStore = {
  load(): ConnectionSettings | null;
  save(settings: ConnectionSettings): void;
};

// The format releases before accounts (#17) read; frozen (ADR 0025).
const storageKey = storageKeys.connection;

export function createLocalConnectionSettingsStore(
  storage: KeyValueStorage
): ConnectionSettingsStore {
  return {
    load() {
      const raw = storage.getItem(storageKey);

      if (!raw) {
        return null;
      }

      try {
        const parsed = JSON.parse(raw) as Partial<ConnectionSettings>;

        if (typeof parsed.serverUrl !== "string" || typeof parsed.apiKey !== "string") {
          return null;
        }

        return normalizeConnectionSettings({
          apiKey: parsed.apiKey,
          serverUrl: parsed.serverUrl
        });
      } catch {
        return null;
      }
    },
    save(settings) {
      storage.setItem(storageKey, JSON.stringify(normalizeConnectionSettings(settings)));
    }
  };
}
