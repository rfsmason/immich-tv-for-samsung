// The service's settings, read from environment variables (see README.md).

export type PairServiceConfig = {
  // Where the service is mounted, behind the same host as Immich.
  basePath: string;
  // Immich as the service reaches it, usually over the Docker network.
  immichUrl: string;
  port: number;
  // Immich as the TV and phone reach it; given to the TV with its key.
  publicImmichUrl: string;
  // The service's own public address, for the QR code. Defaults to the
  // public Immich address followed by the base path.
  publicPairUrl: string;
  // Read the client's address from X-Forwarded-For (behind a reverse proxy).
  trustProxy: boolean;
};

export function readConfig(env: Record<string, string | undefined>): PairServiceConfig {
  const immichUrl = trimSlash(required(env, "IMMICH_URL"));
  const publicImmichUrl = trimSlash(required(env, "PUBLIC_IMMICH_URL"));
  const basePath = normalizeBasePath(env.BASE_PATH ?? "/tv-pair");
  const port = Number(env.PORT ?? "3000");

  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error("PORT must be a port number.");
  }

  for (const [name, value] of [
    ["IMMICH_URL", immichUrl],
    ["PUBLIC_IMMICH_URL", publicImmichUrl]
  ] as const) {
    if (!/^https?:\/\/[^/]/.test(value)) {
      throw new Error(`${name} must be an http:// or https:// address.`);
    }
  }

  return {
    basePath,
    immichUrl,
    port,
    publicImmichUrl,
    publicPairUrl: trimSlash(env.PUBLIC_PAIR_URL ?? publicImmichUrl + basePath),
    trustProxy: env.TRUST_PROXY === "true"
  };
}

function required(env: Record<string, string | undefined>, name: string): string {
  const value = env[name]?.trim();

  if (!value) {
    throw new Error(`${name} is required.`);
  }

  return value;
}

function trimSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

function normalizeBasePath(value: string): string {
  const trimmed = trimSlash(value.trim());

  if (trimmed === "") {
    return "";
  }

  if (!/^\/[A-Za-z0-9._~/-]*$/.test(trimmed)) {
    throw new Error("BASE_PATH must be a path such as /tv-pair.");
  }

  return trimmed;
}
