// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PairClient, PairingCheck } from "../api/pairing/pair-client";
import type { ConnectionService } from "../app/connection-service";
import { defaultAppSettings } from "../domain/app-settings";
import { remoteKeys } from "../platform/tizen/keys";
import { byId, loadAppMarkup, pressKey } from "../test/app-markup";
import { mountConnectionScreen, type ConnectionScreenController } from "./connection-screen";

// Settings › Connection › Pair with phone (ADR 0024).

let controller: ConnectionScreenController | null = null;

function mount(client: Partial<PairClient>, serverUrl = "https://photos.example") {
  const pairClient: PairClient = {
    find: vi.fn(async () => "https://photos.example/tv-pair"),
    poll: vi.fn(async (): Promise<PairingCheck> => ({ status: "waiting" })),
    start: vi.fn(async () => ({
      code: "K7QM-4XDP",
      pairUrl: "https://photos.example/tv-pair/#t=secret-token",
      pollIntervalMs: 2000,
      pollSecret: "poll-secret"
    })),
    ...client
  };
  const service: ConnectionService = {
    load: vi.fn(() => ({ apiKey: "", serverUrl })),
    save: vi.fn((settings) => settings),
    test: vi
      .fn()
      .mockResolvedValue({ serverLabel: "Immich v3.4.2", userLabel: "Sam", versionWarning: null })
  };

  controller = mountConnectionScreen({
    onBack: vi.fn(),
    pairClient,
    service,
    settingsStore: { load: () => defaultAppSettings, save: vi.fn((settings) => settings) }
  });
  controller.show({ allowBack: true });

  return { pairClient, service };
}

function openPairing(): void {
  pressKey(remoteKeys.right);
  pressKey(remoteKeys.down);
  expect(document.activeElement).toBe(byId("pair-with-phone"));
  pressKey(remoteKeys.enter);
}

const status = () => byId("phone-pairing-status").textContent;

beforeEach(() => {
  loadAppMarkup();
  byId("app-shell").hidden = false;
  vi.useFakeTimers();
});

afterEach(() => {
  controller?.destroy();
  controller = null;
  vi.useRealTimers();
});

describe("Pair with phone", () => {
  it("shows the code and QR code, then puts the paired key in the API key field", async () => {
    const poll = vi
      .fn<PairClient["poll"]>()
      .mockResolvedValueOnce({ status: "waiting" })
      .mockResolvedValueOnce({
        apiKey: "paired-key",
        serverUrl: "https://photos.example",
        status: "approved",
        userName: "Sam"
      });
    const { pairClient, service } = mount({ poll });

    openPairing();
    expect(byId("phone-pairing").hidden).toBe(false);
    expect(byId("api-key").closest("[hidden]")).not.toBeNull();
    expect(document.activeElement).toBe(byId("phone-pairing-cancel"));

    await vi.waitFor(() => expect(byId("phone-pairing-code").textContent).toBe("K7QM-4XDP"));
    expect(pairClient.find).toHaveBeenCalledWith("https://photos.example");
    expect(pairClient.start).toHaveBeenCalledWith("https://photos.example/tv-pair", "Samsung TV");
    expect(byId("phone-pairing-address").textContent).toBe("photos.example/tv-pair");
    // An attribute check, as Chromium 63 sees it: the tile is a <div>, since
    // SVG elements there have no hidden property.
    expect(byId("phone-pairing-qr").hasAttribute("hidden")).toBe(false);
    expect(byId("phone-pairing-qr").tagName).toBe("DIV");
    expect(byId("phone-pairing-qr").querySelector("svg")?.getAttribute("viewBox")).toBe(
      "0 0 41 41"
    );
    expect(byId("phone-pairing-qr").querySelector("path")?.getAttribute("d")).toMatch(/^M\d/);
    expect(status()).toBe("Waiting for your phone…");

    await vi.advanceTimersByTimeAsync(2000);
    expect(poll).toHaveBeenCalledWith("https://photos.example/tv-pair", "poll-secret");
    expect(byId("phone-pairing").hidden).toBe(false);

    await vi.advanceTimersByTimeAsync(2000);
    expect(byId("phone-pairing").hidden).toBe(true);
    expect(byId<HTMLInputElement>("api-key").value).toBe("paired-key");
    expect(byId("api-key").closest("[hidden]")).toBeNull();
    expect(document.activeElement).toBe(byId("settings-save"));
    expect(byId("settings-summary").textContent).toContain("Paired as Sam");
    expect(service.test).toHaveBeenCalledWith({
      apiKey: "paired-key",
      serverUrl: "https://photos.example"
    });

    // Nothing polls after pairing.
    await vi.advanceTimersByTimeAsync(10000);
    expect(poll).toHaveBeenCalledTimes(2);
  });

  it("pairs from just the address, filling in the server Immich is known by", async () => {
    const poll = vi.fn<PairClient["poll"]>().mockResolvedValue({
      apiKey: "paired-key",
      serverUrl: "https://photos.example",
      status: "approved",
      userName: "Sam"
    });
    const { pairClient } = mount({ poll }, "photos.example");

    openPairing();
    await vi.waitFor(() => expect(pairClient.find).toHaveBeenCalledWith("photos.example"));
    await vi.waitFor(() => expect(byId("phone-pairing-code").textContent).toBe("K7QM-4XDP"));
    await vi.advanceTimersByTimeAsync(2000);

    expect(byId<HTMLInputElement>("server-url").value).toBe("https://photos.example");
    expect(byId<HTMLInputElement>("api-key").value).toBe("paired-key");
  });

  it("explains when the server has no pairing service", async () => {
    const { pairClient } = mount({ find: vi.fn(async () => null) });

    openPairing();
    await vi.waitFor(() => expect(byId("phone-pairing").hidden).toBe(true));
    expect(pairClient.start).not.toHaveBeenCalled();
    expect(byId("connection-status").textContent).toContain("no pairing service");
    expect(document.activeElement).toBe(byId("pair-with-phone"));
  });

  it("asks for the server address first", () => {
    const { pairClient } = mount({}, "");

    openPairing();
    expect(pairClient.find).not.toHaveBeenCalled();
    expect(byId("phone-pairing").hidden).toBe(true);
    expect(byId("connection-status").textContent).toContain("server address first");
  });

  it("offers a new code when one expires", async () => {
    const poll = vi.fn<PairClient["poll"]>().mockResolvedValue({ status: "expired" });
    const { pairClient } = mount({ poll });

    openPairing();
    await vi.waitFor(() => expect(byId("phone-pairing-code").textContent).toBe("K7QM-4XDP"));
    await vi.advanceTimersByTimeAsync(2000);
    expect(status()).toBe("This code has expired.");
    expect(byId("phone-pairing-restart").hidden).toBe(false);
    expect(document.activeElement).toBe(byId("phone-pairing-restart"));

    pressKey(remoteKeys.enter);
    await vi.waitFor(() => expect(pairClient.start).toHaveBeenCalledTimes(2));
    expect(byId("phone-pairing-restart").hidden).toBe(true);
  });

  it("keeps waiting through a few failed checks, then gives up", async () => {
    const poll = vi.fn<PairClient["poll"]>().mockRejectedValue(new Error("offline"));
    mount({ poll });

    openPairing();
    await vi.waitFor(() => expect(byId("phone-pairing-code").textContent).toBe("K7QM-4XDP"));
    await vi.advanceTimersByTimeAsync(8000);
    expect(status()).toBe("Waiting for your phone…");
    await vi.advanceTimersByTimeAsync(2000);
    expect(poll).toHaveBeenCalledTimes(5);
    expect(status()).toBe("The TV lost touch with the pairing service.");
  });

  it("cancels with Back or Cancel, and stops checking", async () => {
    const { pairClient } = mount({});

    openPairing();
    await vi.waitFor(() => expect(byId("phone-pairing-code").textContent).toBe("K7QM-4XDP"));
    pressKey(remoteKeys.back);
    expect(byId("phone-pairing").hidden).toBe(true);
    expect(document.activeElement).toBe(byId("pair-with-phone"));
    await vi.advanceTimersByTimeAsync(10000);
    expect(pairClient.poll).not.toHaveBeenCalled();

    pressKey(remoteKeys.enter);
    await vi.waitFor(() => expect(byId("phone-pairing").hidden).toBe(false));
    expect(document.activeElement).toBe(byId("phone-pairing-cancel"));
    pressKey(remoteKeys.enter);
    expect(byId("phone-pairing").hidden).toBe(true);
  });
});
