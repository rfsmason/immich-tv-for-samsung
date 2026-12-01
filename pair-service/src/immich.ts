// The Immich calls the service makes, all to the Immich server it is set up
// for. Credentials pass through once and are never stored or logged.

export type ImmichUser = { name: string };

export type ImmichClient = {
  // Creates a key for the TV with the given permissions; returns its secret.
  createApiKey(accessToken: string, name: string, permissions: readonly string[]): Promise<string>;
  // Signs in with a password; returns a session token, or null when refused.
  login(email: string, password: string): Promise<{ accessToken: string; name: string } | null>;
  logout(accessToken: string): Promise<void>;
  // The owner of an API key, or null when Immich refuses the key.
  readKeyOwner(apiKey: string): Promise<ImmichUser | null>;
};

export class ImmichError extends Error {}

const requestTimeoutMs = 10_000;

export function createImmichClient(baseUrl: string, fetchImpl: typeof fetch = fetch): ImmichClient {
  async function request(path: string, init: RequestInit): Promise<Response> {
    try {
      return await fetchImpl(`${baseUrl}/api${path}`, {
        ...init,
        signal: AbortSignal.timeout(requestTimeoutMs)
      });
    } catch {
      throw new ImmichError("Immich could not be reached.");
    }
  }

  async function readJson(response: Response): Promise<Record<string, unknown>> {
    try {
      const body: unknown = await response.json();
      return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    } catch {
      throw new ImmichError("Immich sent a response the service couldn't read.");
    }
  }

  return {
    async createApiKey(accessToken, name, permissions) {
      const response = await request("/api-keys", {
        body: JSON.stringify({ name, permissions }),
        headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
        method: "POST"
      });

      if (!response.ok) {
        throw new ImmichError(`Immich refused to create the key (${response.status}).`);
      }

      const body = await readJson(response);

      if (typeof body.secret !== "string" || !body.secret) {
        throw new ImmichError("Immich didn't return the new key.");
      }

      return body.secret;
    },
    async login(email, password) {
      const response = await request("/auth/login", {
        body: JSON.stringify({ email, password }),
        headers: { "content-type": "application/json" },
        method: "POST"
      });

      if (response.status === 400 || response.status === 401) {
        return null;
      }

      if (!response.ok) {
        throw new ImmichError(`Immich refused the sign-in (${response.status}).`);
      }

      const body = await readJson(response);

      if (typeof body.accessToken !== "string") {
        throw new ImmichError("Immich didn't return a session.");
      }

      return {
        accessToken: body.accessToken,
        name: typeof body.name === "string" ? body.name : ""
      };
    },
    async logout(accessToken) {
      await request("/auth/logout", {
        headers: { authorization: `Bearer ${accessToken}` },
        method: "POST"
      });
    },
    async readKeyOwner(apiKey) {
      const response = await request("/users/me", { headers: { "x-api-key": apiKey } });

      if (response.status === 401 || response.status === 403) {
        return null;
      }

      if (!response.ok) {
        throw new ImmichError(`Immich couldn't check the key (${response.status}).`);
      }

      const body = await readJson(response);

      return { name: typeof body.name === "string" ? body.name : "" };
    }
  };
}
