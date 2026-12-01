import { describe, expect, it } from "vitest";
import { albumPinScopeLimit, createLocalAlbumPinStore } from "./album-pin-store";

function memoryStorage(values: Record<string, string> = {}, full = false) {
  return {
    getItem: (key: string) => values[key] ?? null,
    setItem: (key: string, value: string) => {
      if (full) {
        throw new Error("QuotaExceededError");
      }
      values[key] = value;
    },
    values
  };
}

describe("album pin store", () => {
  it("keeps each account's pins apart", () => {
    const store = createLocalAlbumPinStore(memoryStorage());

    expect(store.save("chris", ["a", "b"])).toBe(true);
    store.save("mum", ["c"]);

    expect(store.load("chris")).toEqual(["a", "b"]);
    expect(store.load("mum")).toEqual(["c"]);
    expect(store.load("nobody")).toEqual([]);
  });

  it("keeps up to 8 accounts, dropping the least recently changed", () => {
    const store = createLocalAlbumPinStore(memoryStorage());

    for (let index = 0; index <= albumPinScopeLimit; index += 1) {
      store.save(`account-${index}`, ["a"]);
    }

    expect(store.load("account-0")).toEqual([]);
    expect(store.load("account-1")).toEqual(["a"]);
    expect(store.load(`account-${albumPinScopeLimit}`)).toEqual(["a"]);
  });

  it("stores a version, and reads damaged data as no pins", () => {
    const storage = memoryStorage({ "immich-tv.album-pins": "not json" });
    const store = createLocalAlbumPinStore(storage);

    expect(store.load("chris")).toEqual([]);
    store.save("chris", ["a", "a", ""]);
    expect(JSON.parse(storage.values["immich-tv.album-pins"]!)).toEqual({
      scopes: [{ albumIds: ["a"], scope: "chris" }],
      version: 1
    });
  });

  it("leaves a newer release's pins alone rather than replacing them", () => {
    const newer = JSON.stringify({ later: true, version: 2 });
    const storage = memoryStorage({ "immich-tv.album-pins": newer });
    const store = createLocalAlbumPinStore(storage);

    expect(store.load("chris")).toEqual([]);
    expect(store.save("chris", ["a"])).toBe(false);
    expect(storage.values["immich-tv.album-pins"]).toBe(newer);
  });

  it("reports a save the TV refuses", () => {
    expect(createLocalAlbumPinStore(memoryStorage({}, true)).save("chris", ["a"])).toBe(false);
  });
});
