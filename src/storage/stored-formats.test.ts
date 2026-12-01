import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { defaultAppSettings } from "../domain/app-settings";
import { isAppError, toUserMessage } from "../errors/app-error";
import { createLocalAccountStore } from "./account-store";
import { appSettingsSchemaVersion, createLocalAppSettingsStore } from "./app-settings-store";
import {
  clearStoredData,
  keepUnknownFields,
  readStoredObject,
  readStoredVersion,
  storageKeys,
  writeStoredValue
} from "./stored-value";
import { createLocalViewingHistoryStore } from "./viewing-history-store";

// The rules for what the app stores on the TV (ADR 0025).

function memoryStorage(values: Record<string, string> = {}, options: { full?: boolean } = {}) {
  return {
    getItem: (key: string) => (key in values && values[key] ? values[key]! : null),
    removeItem: (key: string) => {
      delete values[key];
    },
    setItem: (key: string, value: string) => {
      if (options.full) {
        throw new Error("QuotaExceededError");
      }
      values[key] = value;
    },
    values
  };
}

const connection = { apiKey: "key-1", serverUrl: "https://photos.example" };

describe("stored values", () => {
  it("reads a stored object, and nothing from an empty, broken or non-object value", () => {
    const storage = memoryStorage({ a: '{"version":2}', b: "not json", c: "[1]", d: "" });

    expect(readStoredObject(storage, "a")).toEqual({ version: 2 });
    expect(readStoredObject(storage, "b")).toBeNull();
    expect(readStoredObject(storage, "c")).toBeNull();
    expect(readStoredObject(storage, "d")).toBeNull();
    expect(readStoredObject(storage, "missing")).toBeNull();
  });

  it("reads a version number, 0 when there is none or it isn't one", () => {
    expect(readStoredVersion({ version: 3 })).toBe(3);
    expect(readStoredVersion({ schemaVersion: 6 }, "schemaVersion")).toBe(6);
    expect(readStoredVersion({ version: "3" })).toBe(0);
    expect(readStoredVersion({ version: 1.5 })).toBe(0);
    expect(readStoredVersion(null)).toBe(0);
  });

  it("reports a write the TV refuses instead of throwing", () => {
    expect(writeStoredValue(memoryStorage({}, { full: true }), "a", { b: 1 })).toBe(false);
    const storage = memoryStorage();
    expect(writeStoredValue(storage, "a", { b: 1 })).toBe(true);
    expect(storage.values.a).toBe('{"b":1}');
  });

  it("keeps fields this release doesn't know", () => {
    expect(keepUnknownFields({ a: 1, later: true }, { a: 2 })).toEqual({ a: 2, later: true });
    expect(keepUnknownFields(null, { a: 2 })).toEqual({ a: 2 });
  });

  it("clears every key the app stores, and nothing else", () => {
    const values: Record<string, string> = { other: "kept" };
    Object.values(storageKeys).forEach((key) => {
      values[key] = "{}";
    });
    const storage = memoryStorage(values);

    expect(clearStoredData(storage)).toBe(true);
    expect(storage.values).toEqual({ other: "kept" });

    // Without removeItem, each key is left empty, which reads as nothing.
    const plain = { getItem: storage.getItem, setItem: storage.setItem };
    storage.values[storageKeys.accounts] = "{}";
    clearStoredData(plain);
    expect(readStoredObject(plain, storageKeys.accounts)).toBeNull();
  });

  it("lists every key the app's code stores, and the README documents each", () => {
    const listed = new Set<string>(Object.values(storageKeys));
    const found = new Set<string>();
    const walk = (dir: string): void => {
      readdirSync(dir).forEach((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return walk(path);
        if (!path.endsWith(".ts") || path.endsWith(".test.ts")) return;
        (readFileSync(path, "utf8").match(/"immich-tv\.[a-z-]+"/g) ?? []).forEach((key) =>
          found.add(key.slice(1, -1))
        );
      });
    };
    walk(join(__dirname, ".."));

    found.forEach((key) => expect(listed).toContain(key));
    const readme = readFileSync(join(__dirname, "../../README.md"), "utf8");
    listed.forEach((key) => expect(readme).toContain(`\`${key}\``));
  });
});

describe("app settings from a newer release", () => {
  it("keeps its version and the settings this release doesn't know", () => {
    const storage = memoryStorage({
      [storageKeys.appSettings]: JSON.stringify({
        autoplayVideos: true,
        laterSetting: "kept",
        schemaVersion: appSettingsSchemaVersion + 3
      })
    });
    const store = createLocalAppSettingsStore(storage);

    expect(store.load().autoplayVideos).toBe(true);
    store.save({ ...store.load(), autoplayVideos: false });

    const stored = JSON.parse(storage.values[storageKeys.appSettings]!);
    expect(stored).toMatchObject({
      autoplayVideos: false,
      laterSetting: "kept",
      schemaVersion: appSettingsSchemaVersion + 3
    });
  });

  it("writes this release's version over an older one", () => {
    const storage = memoryStorage({
      [storageKeys.appSettings]: JSON.stringify({ schemaVersion: 1 })
    });

    createLocalAppSettingsStore(storage).save(defaultAppSettings);
    expect(JSON.parse(storage.values[storageKeys.appSettings]!).schemaVersion).toBe(
      appSettingsSchemaVersion
    );
  });

  it("says when the TV refuses to save, instead of claiming it saved", () => {
    const store = createLocalAppSettingsStore(memoryStorage({}, { full: true }));
    let error: unknown = null;

    try {
      store.save(defaultAppSettings);
    } catch (caught) {
      error = caught;
    }

    expect(isAppError(error) && error.kind).toBe("storage");
    expect(toUserMessage(error)).toBe("Couldn't save on this TV. Its storage may be full.");
  });
});

describe("accounts from a newer release", () => {
  it("keeps its version and the fields this release doesn't know", () => {
    const storage = memoryStorage({
      [storageKeys.accounts]: JSON.stringify({
        accounts: [
          { ...connection, ambientAlbum: null, id: "a", name: "Chris", pin: "hashed" },
          { ...connection, ambientAlbum: null, apiKey: "key-2", id: "b", name: "Mum" }
        ],
        activeId: "a",
        laterField: 1,
        version: 4
      })
    });
    const store = createLocalAccountStore(storage);

    expect(store.list().accounts.map((account) => account.name)).toEqual(["Chris", "Mum"]);
    store.setName("Christopher");
    store.remove("b");

    const stored = JSON.parse(storage.values[storageKeys.accounts]!);
    expect(stored.version).toBe(4);
    expect(stored.laterField).toBe(1);
    expect(stored.accounts).toEqual([
      { ...connection, ambientAlbum: null, id: "a", name: "Christopher", pin: "hashed" }
    ]);
  });

  it("says when the TV refuses to save a connection", () => {
    const store = createLocalAccountStore(memoryStorage({}, { full: true }));

    expect(() => store.save(connection)).toThrow(
      expect.objectContaining({ kind: "storage" }) as Error
    );
  });

  it("still opens with the old connection when the TV can't save the accounts", () => {
    const storage = memoryStorage({ [storageKeys.connection]: JSON.stringify(connection) });
    storage.setItem = () => {
      throw new Error("QuotaExceededError");
    };

    expect(createLocalAccountStore(storage).load()).toEqual(connection);
  });
});

describe("viewing history from a newer release", () => {
  it("reads as empty and is left alone rather than replaced", () => {
    const newer = JSON.stringify({ version: 3, later: [] });
    const storage = memoryStorage({ [storageKeys.viewingHistory]: newer });
    const store = createLocalViewingHistoryStore(storage);

    expect(store.load("scope")).toEqual([]);
    store.record("scope", {
      assetId: "asset",
      source: { id: "album", kind: "album", title: "Album" },
      viewedAt: 1
    });
    expect(storage.values[storageKeys.viewingHistory]).toBe(newer);
  });
});
