import { describe, expect, it, vi } from "vitest";
import { createImmichClient, ImmichError } from "./immich.ts";

function respond(status: number, body: unknown = {}) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status }));
}

describe("Immich client", () => {
  it("signs in, creates a key with a session token, and signs out", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ accessToken: "session", name: "Sam" })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ secret: "tv-key" }), { status: 201 }))
      .mockResolvedValueOnce(new Response("{}"));
    const immich = createImmichClient("http://immich:2283", fetchImpl);

    expect(await immich.login("sam@example.com", "pw")).toEqual({
      accessToken: "session",
      name: "Sam"
    });
    expect(await immich.createApiKey("session", "Immich TV – Lounge", ["asset.read"])).toBe(
      "tv-key"
    );
    await immich.logout("session");

    const [loginUrl, loginInit] = fetchImpl.mock.calls[0]!;
    expect(loginUrl).toBe("http://immich:2283/api/auth/login");
    expect(JSON.parse(String(loginInit?.body))).toEqual({
      email: "sam@example.com",
      password: "pw"
    });

    const [keyUrl, keyInit] = fetchImpl.mock.calls[1]!;
    expect(keyUrl).toBe("http://immich:2283/api/api-keys");
    expect(keyInit?.headers).toMatchObject({ authorization: "Bearer session" });
    expect(JSON.parse(String(keyInit?.body))).toEqual({
      name: "Immich TV – Lounge",
      permissions: ["asset.read"]
    });

    expect(fetchImpl.mock.calls[2]![0]).toBe("http://immich:2283/api/auth/logout");
  });

  it("reads a refused sign-in or key as null", async () => {
    expect(await createImmichClient("http://i", respond(401)).login("a@b.c", "x")).toBeNull();
    expect(await createImmichClient("http://i", respond(400)).login("a", "x")).toBeNull();
    expect(await createImmichClient("http://i", respond(401)).readKeyOwner("k")).toBeNull();
    expect(await createImmichClient("http://i", respond(403)).readKeyOwner("k")).toBeNull();
    expect(
      await createImmichClient("http://i", respond(200, { name: "Alex" })).readKeyOwner("k")
    ).toEqual({
      name: "Alex"
    });
  });

  it("turns other failures into ImmichError", async () => {
    await expect(createImmichClient("http://i", respond(500)).login("a@b.c", "x")).rejects.toThrow(
      ImmichError
    );
    await expect(
      createImmichClient("http://i", respond(403)).createApiKey("s", "n", [])
    ).rejects.toThrow("refused to create the key (403)");
    await expect(
      createImmichClient("http://i", respond(201, {})).createApiKey("s", "n", [])
    ).rejects.toThrow("didn't return the new key");
    await expect(
      createImmichClient(
        "http://i",
        vi.fn().mockRejectedValue(new TypeError("fetch failed"))
      ).readKeyOwner("k")
    ).rejects.toThrow("could not be reached");
  });
});
