import {
  emptyAccountList,
  isConnected,
  normalizeAccountList,
  type Account,
  type AccountList
} from "../domain/accounts";
import type { AmbientSettings } from "../domain/ambient";
import { normalizeConnectionSettings } from "../utils/url";
import {
  createLocalConnectionSettingsStore,
  type ConnectionSettingsStore,
  type KeyValueStorage
} from "./connection-settings-store";

// The saved Immich accounts (#17), behind the connection store's interface:
// load() and save() read and change the account in use, so everything that
// used the single saved connection works unchanged.
//
// Stored under its own key, with a version. The first start after updating
// turns the single saved connection into the first account. The account in
// use is also still written to the old key, so a TV moved back to an older
// release keeps working with it.

export type AccountStore = ConnectionSettingsStore & {
  // Switches to an account; returns it, or null for an unknown id.
  activate(id: string): Account | null;
  // A new, empty account, put in use; Settings then fills in its connection.
  add(): Account;
  list(): AccountList;
  // Removes an account; when it was in use, the first one left takes over.
  remove(id: string): AccountList;
  // Records the ambient album of the account in use.
  setAmbientAlbum(album: AmbientSettings["album"]): void;
  // Records the name of the Immich user the account in use signs in as.
  setName(name: string): void;
};

const accountsKey = "immich-tv.accounts";
const legacyConnectionKey = "immich-tv.connection";
export const accountsSchemaVersion = 1;

export function createLocalAccountStore(
  storage: KeyValueStorage,
  createId: () => string = createAccountId
): AccountStore {
  const legacy = createLocalConnectionSettingsStore(storage);

  function read(): AccountList {
    const raw = storage.getItem(accountsKey);

    if (raw) {
      try {
        return normalizeAccountList(JSON.parse(raw));
      } catch {
        // Unreadable: start again from the old single connection below.
      }
    }

    const connection = legacy.load();

    if (!connection) {
      return emptyAccountList;
    }

    const account: Account = { ...connection, ambientAlbum: null, id: createId(), name: "" };

    return write({ accounts: [account], activeId: account.id });
  }

  function write(list: AccountList): AccountList {
    storage.setItem(accountsKey, JSON.stringify({ ...list, version: accountsSchemaVersion }));

    const active = list.accounts.find((account) => account.id === list.activeId);

    if (isConnected(active)) {
      legacy.save({ apiKey: active.apiKey, serverUrl: active.serverUrl });
    } else {
      storage.setItem(legacyConnectionKey, "");
    }

    return list;
  }

  function updateActive(change: (account: Account) => Account): void {
    const list = read();

    write({
      ...list,
      accounts: list.accounts.map((account) =>
        account.id === list.activeId ? change(account) : account
      )
    });
  }

  return {
    activate(id) {
      const list = read();
      const account = list.accounts.find((candidate) => candidate.id === id) ?? null;

      if (account) {
        write({ ...list, activeId: id });
      }

      return account;
    },
    add() {
      const list = read();
      const account: Account = {
        ambientAlbum: null,
        apiKey: "",
        id: createId(),
        name: "",
        serverUrl: ""
      };

      // An earlier new account left empty is replaced, not kept.
      write({
        accounts: list.accounts.filter(isConnected).concat(account),
        activeId: account.id
      });

      return account;
    },
    list: read,
    load() {
      const list = read();
      const active = list.accounts.find((account) => account.id === list.activeId);

      return isConnected(active) ? { apiKey: active.apiKey, serverUrl: active.serverUrl } : null;
    },
    remove(id) {
      const list = read();
      const accounts = list.accounts.filter((account) => account.id !== id);
      const activeId =
        list.activeId === id ? (accounts.filter(isConnected)[0]?.id ?? null) : list.activeId;

      return write({ accounts, activeId });
    },
    save(settings) {
      const connection = normalizeConnectionSettings(settings);
      const list = read();
      const active = list.accounts.find((account) => account.id === list.activeId);

      if (!active) {
        const account: Account = { ...connection, ambientAlbum: null, id: createId(), name: "" };

        write({ accounts: list.accounts.concat(account), activeId: account.id });
        return;
      }

      // A different server or key may be a different person: forget the name
      // until it is known again.
      const sameAccount =
        active.serverUrl === connection.serverUrl && active.apiKey === connection.apiKey;

      updateActive((account) => ({
        ...account,
        ...connection,
        name: sameAccount ? account.name : ""
      }));
    },
    setAmbientAlbum(album) {
      updateActive((account) => ({ ...account, ambientAlbum: album }));
    },
    setName(name) {
      updateActive((account) => ({ ...account, name: name.trim() }));
    }
  };
}

function createAccountId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
