import type { KeyValueStorage } from "./connection-settings-store";

// What the app keeps in the TV's localStorage, and the rules for its stored
// formats (ADR 0025). Every key is listed here, so Reset this TV clears them
// all and the README's list of what is stored can be checked against it.

export const storageKeys = {
  // The saved Immich accounts (#17), with a version.
  accounts: "immich-tv.accounts",
  // Display, Home and Ambient settings, with a version (schemaVersion).
  appSettings: "immich-tv.app-settings",
  // The connection in use, in the format releases before accounts read. Its
  // format is frozen: it is written only so an older release keeps working.
  connection: "immich-tv.connection",
  // Pinned albums for each Immich account (#30), with a version.
  albumPins: "immich-tv.album-pins",
  // A fingerprint of the installer's connection details (ADR 0022).
  installPreset: "immich-tv.install-preset",
  // Recently Viewed, for up to 8 accounts, with a version.
  viewingHistory: "immich-tv.viewing-history"
} as const;

// A stored JSON object, or null when the key is empty or unreadable.
export function readStoredObject(
  storage: KeyValueStorage,
  key: string
): Record<string, unknown> | null {
  const raw = storage.getItem(key);

  if (!raw) {
    return null;
  }

  try {
    const value: unknown = JSON.parse(raw);

    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

// A stored version number; 0 when there is none.
export function readStoredVersion(
  stored: Record<string, unknown> | null,
  field = "version"
): number {
  const version = stored?.[field];

  return typeof version === "number" && Number.isInteger(version) && version > 0 ? version : 0;
}

// Writes a value; false when the TV refuses, for example when its storage is
// full. localStorage throws then, which would otherwise end whatever saved.
export function writeStoredValue(storage: KeyValueStorage, key: string, value: unknown): boolean {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

// Clears everything the app has stored on this TV (Settings › Accounts ›
// Reset this TV). Returns false when the TV refused to clear something.
export function clearStoredData(storage: KeyValueStorage): boolean {
  let cleared = true;

  Object.values(storageKeys).forEach((key) => {
    try {
      if (storage.removeItem) {
        storage.removeItem(key);
      } else {
        storage.setItem(key, "");
      }
    } catch {
      cleared = false;
    }
  });

  return cleared;
}

// Carries stored fields a newer release wrote, and this one doesn't know,
// into what this release writes, so moving back to an older release and
// forward again loses nothing (ADR 0025).
export function keepUnknownFields<T extends object>(
  stored: Record<string, unknown> | null,
  next: T
): T {
  return stored ? { ...stored, ...next } : next;
}
