import { describe, expect, it, vi } from "vitest";
import { createAccountIdentity } from "./account-identity";

const logger = { error: vi.fn(), info: vi.fn(), warn: vi.fn() };
const chris = { apiKey: "key-1", serverUrl: "https://photos.example" };

function userResponse(id: string) {
  return new Response(JSON.stringify({ email: "e", id, name: "n" }), {
    headers: { "Content-Type": "application/json" },
    status: 200
  });
}

describe("account identity", () => {
  it("asks Immich once per connection, and again after a failure", async () => {
    const fetchImpl = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockImplementation(async () => userResponse("user-1"));
    const identity = createAccountIdentity({ fetchImpl, logger });

    await expect(identity.scope(chris)).rejects.toBeTruthy();
    await expect(identity.scope(chris)).resolves.toBe('["https://photos.example","user-1"]');
    await identity.scope({ ...chris });
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    await identity.scope({ ...chris, apiKey: "key-2" });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
});
