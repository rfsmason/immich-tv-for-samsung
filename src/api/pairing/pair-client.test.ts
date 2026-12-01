import { describe, expect, it, vi } from "vitest";
import { createPairClient, hasScheme, readPairServiceCandidates } from "./pair-client";

function reply(status: number, body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

describe("pairing service client", () => {
  it("looks beside Immich, then on port 2284 of the same host", () => {
    expect(readPairServiceCandidates("https://photos.example/")).toEqual([
      "https://photos.example/tv-pair",
      "http://photos.example:2284/tv-pair"
    ]);
    expect(readPairServiceCandidates("http://192.168.1.10:2283/api")).toEqual([
      "http://192.168.1.10:2283/tv-pair",
      "http://192.168.1.10:2284/tv-pair"
    ]);
  });

  it("tries an address typed without a scheme as https://, then http://", () => {
    expect(readPairServiceCandidates("photos.example")).toEqual([
      "https://photos.example/tv-pair",
      "http://photos.example/tv-pair",
      "http://photos.example:2284/tv-pair"
    ]);
    expect(hasScheme("photos.example")).toBe(false);
    expect(hasScheme("HTTPS://photos.example")).toBe(true);
  });

  it("finds the service where it answers as itself", async () => {
    const fetchImpl = vi.fn((url: string) =>
      url.startsWith("http://192.168.1.10:2284")
        ? reply(200, { protocol: 1, service: "immich-tv-pair" })
        : reply(200, { some: "immich page" })
    );
    const client = createPairClient({ fetchImpl: fetchImpl as unknown as typeof fetch });

    expect(await client.find("http://192.168.1.10:2283")).toBe("http://192.168.1.10:2284/tv-pair");
    expect(fetchImpl).toHaveBeenCalledWith(
      "http://192.168.1.10:2283/tv-pair/api/info",
      expect.anything()
    );
  });

  it("reports no service when nothing answers, including a network error", async () => {
    const fetchImpl = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockImplementationOnce(() => reply(404, {}));
    const client = createPairClient({ fetchImpl });

    expect(await client.find("https://photos.example")).toBeNull();
  });

  it("gives up on a service that doesn't answer in time", async () => {
    vi.useFakeTimers();
    const client = createPairClient({
      fetchImpl: () => new Promise<Response>(() => undefined),
      timeoutMs: 1000
    });
    const found = client.find("https://photos.example");

    await vi.advanceTimersByTimeAsync(2000);
    expect(await found).toBeNull();
    vi.useRealTimers();
  });

  it("starts a pairing and reads its answers", async () => {
    const fetchImpl = vi
      .fn()
      .mockImplementationOnce(() =>
        reply(201, {
          code: "K7QM-4XDP",
          expiresAt: "2026-12-01T12:10:00.000Z",
          pairUrl: "https://photos.example/tv-pair/#t=token",
          pollIntervalSeconds: 2,
          pollSecret: "secret"
        })
      )
      .mockImplementationOnce(() => reply(200, { status: "waiting" }))
      .mockImplementationOnce(() =>
        reply(200, {
          apiKey: "key",
          serverUrl: "https://photos.example",
          status: "approved",
          userName: "Sam"
        })
      )
      .mockImplementationOnce(() => reply(404, { status: "expired" }));
    const client = createPairClient({ fetchImpl });
    const service = "https://photos.example/tv-pair";

    expect(await client.start(service, "Lounge")).toEqual({
      code: "K7QM-4XDP",
      pairUrl: "https://photos.example/tv-pair/#t=token",
      pollIntervalMs: 2000,
      pollSecret: "secret"
    });
    expect(fetchImpl.mock.calls[0]![1]).toMatchObject({
      body: JSON.stringify({ deviceName: "Lounge" }),
      method: "POST"
    });
    expect(await client.poll(service, "secret")).toEqual({ status: "waiting" });
    expect(await client.poll(service, "secret")).toEqual({
      apiKey: "key",
      serverUrl: "https://photos.example",
      status: "approved",
      userName: "Sam"
    });
    expect(await client.poll(service, "secret")).toEqual({ status: "expired" });
  });

  it("passes on the service's own error message", async () => {
    const client = createPairClient({
      fetchImpl: () =>
        reply(429, { error: "Too many pairings started. Try again in a few minutes." })
    });

    await expect(client.start("https://photos.example/tv-pair", "TV")).rejects.toThrow(
      "Too many pairings started"
    );
    await expect(client.poll("https://photos.example/tv-pair", "s")).rejects.toThrow("Too many");
  });
});
