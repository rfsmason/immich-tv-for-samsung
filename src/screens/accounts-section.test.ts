// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectionService } from "../app/connection-service";
import { defaultAppSettings } from "../domain/app-settings";
import { remoteKeys } from "../platform/tizen/keys";
import { createLocalAccountStore, type AccountStore } from "../storage/account-store";
import { byId, loadAppMarkup, pressKey } from "../test/app-markup";
import { mountConnectionScreen, type ConnectionScreenController } from "./connection-screen";

// Settings › Accounts (#17).

let controller: ConnectionScreenController | null = null;

function memoryStorage() {
  const values: Record<string, string> = {};
  return {
    getItem: (key: string) => (key in values ? values[key]! : null),
    setItem: (key: string, value: string) => {
      values[key] = value;
    }
  };
}

function setUp(store: AccountStore, extra: { onResetDevice?: () => void } = {}) {
  const service: ConnectionService = {
    load: vi.fn(() => store.load()),
    save: vi.fn((settings) => {
      store.save(settings);
      return settings;
    }),
    test: vi
      .fn()
      .mockResolvedValue({ serverLabel: "Immich v3", userLabel: "Mum", versionWarning: null })
  };
  const callbacks = {
    onAddAccount: vi.fn(),
    onRemoveAccount: vi.fn(),
    onSwitchAccount: vi.fn()
  };

  controller = mountConnectionScreen({
    accounts: store,
    onBack: vi.fn(),
    ...callbacks,
    ...extra,
    service,
    settingsStore: { load: () => defaultAppSettings, save: vi.fn((settings) => settings) }
  });
  controller.show({ allowBack: true });

  return { callbacks, service };
}

function twoAccounts(): AccountStore {
  let next = 0;
  const store = createLocalAccountStore(memoryStorage(), () => `account-${(next += 1)}`);

  store.save({ apiKey: "key-1", serverUrl: "https://photos.example" });
  store.setName("Chris");
  store.add();
  store.save({ apiKey: "key-2", serverUrl: "https://photos.example" });
  store.setName("Mum");
  store.activate("account-1");
  return store;
}

function openAccounts(): void {
  pressKey(remoteKeys.down);
  expect(document.activeElement).toBe(byId("settings-section-accounts"));
  pressKey(remoteKeys.right);
}

const accountStatus = () => byId("accounts-status").textContent;

beforeEach(() => {
  loadAppMarkup();
  byId("app-shell").hidden = false;
});

afterEach(() => {
  controller?.destroy();
  controller = null;
});

describe("Settings › Accounts", () => {
  it("lists the accounts with the one in use marked, and switches to another", () => {
    const { callbacks } = setUp(twoAccounts());

    openAccounts();
    const rows = Array.from(byId("accounts-list").querySelectorAll(".account-switch"));
    expect(rows.map((row) => row.getAttribute("aria-label"))).toEqual([
      "Chris, photos.example, in use",
      "Mum, photos.example"
    ]);
    expect(document.activeElement).toBe(rows[0]);

    pressKey(remoteKeys.enter);
    expect(callbacks.onSwitchAccount).not.toHaveBeenCalled();
    expect(accountStatus()).toBe("This account is already in use.");

    // Down passes the first account's Remove, then reaches the second.
    pressKey(remoteKeys.down);
    pressKey(remoteKeys.down);
    expect(document.activeElement).toBe(rows[1]);
    pressKey(remoteKeys.enter);
    expect(callbacks.onSwitchAccount).toHaveBeenCalledWith("account-2");
  });

  it("asks for a second OK before removing an account", () => {
    const { callbacks } = setUp(twoAccounts());

    openAccounts();
    pressKey(remoteKeys.down);
    const remove = document.activeElement as HTMLElement;
    expect(remove.getAttribute("aria-label")).toBe("Remove Chris");

    pressKey(remoteKeys.enter);
    expect(callbacks.onRemoveAccount).not.toHaveBeenCalled();
    expect(remove.textContent).toBe("OK again to remove");
    pressKey(remoteKeys.enter);
    expect(callbacks.onRemoveAccount).toHaveBeenCalledWith("account-1");
  });

  it("waits for other changes to be saved or undone before switching or adding", () => {
    const { callbacks } = setUp(twoAccounts());
    const autoplay = byId<HTMLInputElement>("autoplay-videos");

    autoplay.checked = !autoplay.checked;
    autoplay.dispatchEvent(new Event("change", { bubbles: true }));
    openAccounts();
    pressKey(remoteKeys.down);
    pressKey(remoteKeys.down);
    pressKey(remoteKeys.enter);

    expect(callbacks.onSwitchAccount).not.toHaveBeenCalled();
    expect(accountStatus()).toBe("Save or undo your other changes first.");
  });

  it("adds an account, then opens an empty Connection for it", () => {
    const store = twoAccounts();
    const { callbacks } = setUp(store);

    openAccounts();
    byId("accounts-add").focus();
    pressKey(remoteKeys.enter);
    expect(callbacks.onAddAccount).toHaveBeenCalledTimes(1);

    // What the application does next.
    store.add();
    controller!.startNewAccount();
    expect(byId("settings-panel-connection").hidden).toBe(false);
    expect(byId<HTMLInputElement>("server-url").value).toBe("");
    expect(byId<HTMLInputElement>("api-key").value).toBe("");
    expect(document.activeElement).toBe(byId("server-url"));
    expect(byId("connection-status").textContent).toContain("New account");
  });

  it("names an account after its Immich user when it is saved", async () => {
    const store = twoAccounts();
    store.add();
    const { service } = setUp(store);

    byId<HTMLInputElement>("server-url").value = "https://photos.example";
    byId<HTMLInputElement>("api-key").value = "key-3";
    byId("settings-save").focus();
    pressKey(remoteKeys.enter);

    await vi.waitFor(() => expect(store.list().accounts[2]?.name).toBe("Mum"));
    expect(service.test).toHaveBeenCalledWith({
      apiKey: "key-3",
      serverUrl: "https://photos.example"
    });
  });

  it("resets the TV only after a second OK, starting over when Settings is shown again", () => {
    const resetDevice = vi.fn();
    const store = twoAccounts();
    setUp(store, { onResetDevice: resetDevice });
    const reset = byId("accounts-reset");

    openAccounts();
    byId("accounts-add").focus();
    pressKey(remoteKeys.down);
    expect(document.activeElement).toBe(reset);
    pressKey(remoteKeys.enter);
    expect(resetDevice).not.toHaveBeenCalled();
    expect(reset.textContent).toBe("OK again to reset");
    expect(accountStatus()).toBe("This removes every account and setting from this TV.");

    // Shown again, the section starts over.
    controller!.refreshAccounts();
    expect(reset.textContent).toBe("Reset this TV");

    reset.focus();
    pressKey(remoteKeys.enter);
    pressKey(remoteKeys.enter);
    expect(resetDevice).toHaveBeenCalledTimes(1);
  });

  it("shows the accounts again, and the new account in use, after a removal", () => {
    const store = twoAccounts();
    setUp(store);

    openAccounts();
    store.remove("account-1");
    controller!.refreshAccounts("Account removed. Now showing Mum.");
    expect(accountStatus()).toBe("Account removed. Now showing Mum.");
    expect(
      Array.from(byId("accounts-list").querySelectorAll(".account-switch")).map((row) =>
        row.getAttribute("aria-label")
      )
    ).toEqual(["Mum, photos.example, in use"]);
    expect(byId<HTMLInputElement>("api-key").value).toBe("key-2");
  });
});
