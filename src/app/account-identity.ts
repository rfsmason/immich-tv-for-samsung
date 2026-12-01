import { createImmichClient } from "../api/immich/client";
import type { RequestTimeouts } from "../api/immich/http";
import type { ConnectionSettings } from "../domain/connection";
import type { Logger } from "../logging/logger";

// Which Immich account a connection signs in as, so what the TV keeps for an
// account (Recently Viewed, ADR 0010; pinned albums) stays with it: the
// server URL plus the Immich user ID from /users/me, as one storage scope.
// Looked up once per connection; a failed lookup is tried again next time.
// The API key is only used in memory, never stored with the scope.

export type AccountIdentity = {
  scope(settings: ConnectionSettings): Promise<string>;
};

export function createAccountIdentity(options: {
  fetchImpl?: typeof fetch;
  logger: Logger;
  timeouts?: Partial<RequestTimeouts>;
}): AccountIdentity {
  let cached: { settings: ConnectionSettings; scope: Promise<string> } | null = null;

  return {
    scope(settings) {
      if (cached && isSameConnection(settings, cached.settings)) {
        return cached.scope;
      }

      const client = createImmichClient({
        fetchImpl: options.fetchImpl,
        logger: options.logger,
        settings,
        timeouts: options.timeouts
      });
      const scope = client
        .getCurrentUser()
        .then((user) => JSON.stringify([settings.serverUrl, user.id]));
      const entry = { scope, settings };

      cached = entry;
      void scope.catch(() => {
        if (cached === entry) {
          cached = null;
        }
      });

      return scope;
    }
  };
}

export function isSameConnection(a: ConnectionSettings, b: ConnectionSettings | null): boolean {
  return a.serverUrl === b?.serverUrl && a.apiKey === b?.apiKey;
}
