import { describe, expect, it, vi } from "vitest";
import { createLocalAlbumPinStore } from "../storage/album-pin-store";
import { testAlbum } from "../test/album";
import { createAlbumPins } from "./album-pins";

const chris = { apiKey: "key-1", serverUrl: "https://photos.example" };
const mum = { apiKey: "key-2", serverUrl: "https://photos.example" };

function setUp() {
  const values: Record<string, string> = {};
  const store = createLocalAlbumPinStore({
    getItem: (key) => values[key] ?? null,
    setItem: (key, value) => {
      values[key] = value;
    }
  });
  let connection: typeof chris | null = chris;
  const identity = {
    scope: vi.fn(async (settings: typeof chris) => {
      if (settings.apiKey === "broken") {
        throw new Error("No user");
      }
      return settings === mum ? "mum" : "chris";
    })
  };
  const pins = createAlbumPins({
    connections: { load: () => connection, save() {} },
    identity,
    store
  });

  return {
    identity,
    pins,
    store,
    use(next: typeof chris | null) {
      connection = next;
    }
  };
}

const albums = (...ids: string[]) => ids.map((id) => testAlbum({ id }));

describe("album pins", () => {
  it("has no pins, and pinning says why, until the account is known", async () => {
    const { pins } = setUp();

    expect(pins.load()).toEqual([]);
    expect(pins.toggle("a")).toBe("unknown-account");
    expect(await pins.identify()).toBe(true);
    expect(pins.toggle("a")).toBe("pinned");
    expect(pins.load()).toEqual(["a"]);
    expect(pins.toggle("a")).toBe("unpinned");
  });

  it("prunes only the account whose albums loaded, keeping other accounts' pins", async () => {
    const { pins, store, use } = setUp();
    store.save("chris", ["a", "gone"]);
    store.save("mum", ["b", "elsewhere"]);

    await pins.identify();
    expect(pins.keepFor(albums("a", "b"))).toEqual(["a"]);
    expect(store.load("chris")).toEqual(["a"]);
    expect(store.load("mum")).toEqual(["b", "elsewhere"]);

    // Changing the connection doesn't touch them either.
    use(mum);
    expect(pins.load()).toEqual([]);
    expect(pins.keepFor(albums("a"))).toEqual([]);
    expect(store.load("mum")).toEqual(["b", "elsewhere"]);
    await pins.identify();
    expect(pins.load()).toEqual(["b", "elsewhere"]);
  });

  it("says so at the limit rather than dropping a pin", async () => {
    const { pins, store } = setUp();
    const full = Array.from({ length: 200 }, (_, index) => `album-${index}`);
    store.save("chris", full);

    await pins.identify();
    expect(pins.toggle("one-more")).toBe("full");
    expect(store.load("chris")).toEqual(full);
    // Unpinning still works.
    expect(pins.toggle("album-0")).toBe("unpinned");
  });

  it("knows no account when Immich doesn't say who the user is", async () => {
    const { pins, use } = setUp();

    await pins.identify();
    use({ apiKey: "broken", serverUrl: chris.serverUrl });
    expect(await pins.identify()).toBe(false);
    expect(pins.toggle("a")).toBe("unknown-account");
    use(null);
    expect(await pins.identify()).toBe(false);
  });

  it("reports a pin the TV couldn't save", async () => {
    const pins = createAlbumPins({
      connections: { load: () => chris, save() {} },
      identity: { scope: async () => "chris" },
      store: { load: () => [], save: () => false }
    });

    await pins.identify();
    expect(pins.toggle("a")).toBe("not-saved");
  });
});
