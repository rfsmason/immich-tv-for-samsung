import type { AmbientSettings } from "./ambient";
import type { ConnectionSettings } from "./connection";

// Immich accounts saved on the TV (#17): each a connection with the name of
// the person it signs in as, and the settings that only make sense for that
// account. One is in use at a time; settings that belong to the TV (display,
// Home rails, sort orders) are shared.

export type Account = ConnectionSettings & {
  // The album ambient mode plays for this account, which another account
  // can't open.
  ambientAlbum: AmbientSettings["album"];
  id: string;
  // The Immich user's name, once known; empty until then.
  name: string;
};

export type AccountList = {
  accounts: Account[];
  activeId: string | null;
};

export const emptyAccountList: AccountList = { accounts: [], activeId: null };

// Keeps well-formed accounts, and an active id only when it names one.
export function normalizeAccountList(value: unknown): AccountList {
  const stored = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const accounts = Array.isArray(stored.accounts)
    ? stored.accounts.map(readAccount).filter((account): account is Account => account !== null)
    : [];
  const unique = accounts.filter(
    (account, index) => accounts.findIndex((other) => other.id === account.id) === index
  );
  const activeId =
    typeof stored.activeId === "string" && unique.some((account) => account.id === stored.activeId)
      ? stored.activeId
      : null;

  return { accounts: unique, activeId };
}

export function isConnected(account: Account | null | undefined): account is Account {
  return Boolean(account && account.serverUrl && account.apiKey);
}

// How an account is shown in Settings: its user's name and server, or the
// server alone before the name is known.
export function describeAccount(account: Account): { name: string; server: string } {
  const server = account.serverUrl.replace(/^https?:\/\//i, "") || "No server yet";

  return { name: account.name || server, server };
}

function readAccount(value: unknown): Account | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const stored = value as Record<string, unknown>;

  if (typeof stored.id !== "string" || !stored.id) {
    return null;
  }

  const album = stored.ambientAlbum as Record<string, unknown> | null | undefined;

  return {
    ambientAlbum:
      album && typeof album.id === "string" && album.id && typeof album.name === "string"
        ? { id: album.id, name: album.name }
        : null,
    apiKey: typeof stored.apiKey === "string" ? stored.apiKey : "",
    id: stored.id,
    name: typeof stored.name === "string" ? stored.name : "",
    serverUrl: typeof stored.serverUrl === "string" ? stored.serverUrl : ""
  };
}
