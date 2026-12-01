import { describe, expect, it } from "vitest";
import { createLocalAccountStore } from "./account-store";

function memoryStorage(values: Record<string, string> = {}) {
  return {
    getItem: (key: string) => (key in values ? values[key]! : null),
    setItem: (key: string, value: string) => {
      values[key] = value;
    },
    values
  };
}

function ids() {
  let next = 0;
  return () => `account-${(next += 1)}`;
}

const lounge = { apiKey: "key-1", serverUrl: "https://photos.example" };
const mum = { apiKey: "key-2", serverUrl: "https://photos.example" };

describe("account store", () => {
  it("turns the single saved connection into the first account, once", () => {
    const storage = memoryStorage({ "immich-tv.connection": JSON.stringify(lounge) });
    const store = createLocalAccountStore(storage, ids());

    expect(store.load()).toEqual(lounge);
    expect(store.list()).toEqual({
      accounts: [{ ...lounge, ambientAlbum: null, id: "account-1", name: "" }],
      activeId: "account-1"
    });
    expect(JSON.parse(storage.values["immich-tv.accounts"]!).version).toBe(1);
    // Read again, it is the same account, not another copy.
    expect(createLocalAccountStore(storage, ids()).list().accounts).toHaveLength(1);
  });

  it("starts with no accounts, and saving creates the first", () => {
    const storage = memoryStorage();
    const store = createLocalAccountStore(storage, ids());

    expect(store.load()).toBeNull();
    store.save({ apiKey: " key-1 ", serverUrl: "https://photos.example/" });
    expect(store.load()).toEqual(lounge);
    expect(store.list().accounts).toHaveLength(1);
  });

  it("adds, switches between and names accounts, keeping the old key in step", () => {
    const storage = memoryStorage({ "immich-tv.connection": JSON.stringify(lounge) });
    const store = createLocalAccountStore(storage, ids());

    store.setName("Chris");
    store.add();
    expect(store.load()).toBeNull();
    expect(storage.values["immich-tv.connection"]).toBe("");

    store.save(mum);
    store.setName("Mum");
    expect(store.load()).toEqual(mum);
    expect(JSON.parse(storage.values["immich-tv.connection"]!)).toEqual(mum);

    expect(store.activate("account-1")).toMatchObject({ name: "Chris" });
    expect(store.load()).toEqual(lounge);
    expect(JSON.parse(storage.values["immich-tv.connection"]!)).toEqual(lounge);
    expect(store.list().accounts.map((account) => account.name)).toEqual(["Chris", "Mum"]);
    expect(store.activate("unknown")).toBeNull();
  });

  it("replaces an account left empty when another is added", () => {
    const store = createLocalAccountStore(memoryStorage(), ids());

    store.save(lounge);
    store.add();
    store.add();
    expect(store.list().accounts.map((account) => account.id)).toEqual(["account-1", "account-3"]);
  });

  it("forgets the name when the connection changes, and keeps it when it doesn't", () => {
    const store = createLocalAccountStore(memoryStorage(), ids());

    store.save(lounge);
    store.setName("Chris");
    store.save(lounge);
    expect(store.list().accounts[0]!.name).toBe("Chris");
    store.save(mum);
    expect(store.list().accounts[0]!.name).toBe("");
  });

  it("keeps each account's ambient album", () => {
    const store = createLocalAccountStore(memoryStorage(), ids());

    store.save(lounge);
    store.setAmbientAlbum({ id: "album-1", name: "Holiday" });
    store.add();
    store.save(mum);
    expect(store.list().accounts.map((account) => account.ambientAlbum)).toEqual([
      { id: "album-1", name: "Holiday" },
      null
    ]);
  });

  it("removes an account, handing over to the next one when it was in use", () => {
    const storage = memoryStorage();
    const store = createLocalAccountStore(storage, ids());

    store.save(lounge);
    store.add();
    store.save(mum);

    expect(store.remove("account-2").activeId).toBe("account-1");
    expect(store.load()).toEqual(lounge);
    expect(store.remove("account-1")).toEqual({ accounts: [], activeId: null });
    expect(store.load()).toBeNull();
    expect(storage.values["immich-tv.connection"]).toBe("");
  });

  it("starts again from the old connection when the accounts are unreadable", () => {
    const storage = memoryStorage({
      "immich-tv.accounts": "{broken",
      "immich-tv.connection": JSON.stringify(lounge)
    });

    expect(createLocalAccountStore(storage, ids()).load()).toEqual(lounge);
  });

  it("drops malformed accounts and an active id that names none", () => {
    const storage = memoryStorage({
      "immich-tv.accounts": JSON.stringify({
        accounts: [
          { id: "a", ...lounge, name: 5, ambientAlbum: { id: 1 } },
          { name: "no id" },
          null
        ],
        activeId: "gone",
        version: 1
      })
    });
    const list = createLocalAccountStore(storage, ids()).list();

    expect(list).toEqual({
      accounts: [{ ...lounge, ambientAlbum: null, id: "a", name: "" }],
      activeId: null
    });
  });
});
