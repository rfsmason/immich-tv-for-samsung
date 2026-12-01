import {
  emptyAccountList,
  isConnected,
  normalizeAccountList,
  type Account,
  type AccountList
} from "../domain/accounts";
import type { AmbientSettings } from "../domain/ambient";
import { AppError } from "../errors/app-error";
import { normalizeConnectionSettings } from "../utils/url";
import {
  createLocalConnectionSettingsStore,
  type ConnectionSettingsStore,
  type KeyValueStorage
} from "./connection-settings-store";
import {
  keepUnknownFields,
  readStoredObject,
  readStoredVersion,
  storageKeys,
  writeStoredValue
} from "./stored-value";

// The saved Immich accounts (#17), behind the connection store's interface:
// load() and save() read and change the account in use, so everything that
// used the single saved connection works unchanged.
//
// Stored under its own key, with a version. The first start after updating
// turns the single saved connection into the first account. The account in
// use is also still written to the old key, so a TV moved back to an older
// release keeps working with it. Fields and a version a newer release wrote
// are kept when this one writes (ADR 0025).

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

const accountsKey = storageKeys.accounts;
const legacyConnectionKey = storageKeys.connection;
export const accountsSchemaVersion = 1;

export function createLocalAccountStore(
  storage: KeyValueStorage,
  createId: () => string = createAccountId
): AccountStore {
  const legacy = createLocalConnectionSettingsStore(storage);

  function read(): AccountList {
    const stored = readStoredObject(storage, accountsKey);

    if (stored) {
      return normalizeAccountList(stored);
    }

    // Nothing readable: start from the old single connection, if there is one.
    const connection = legacy.load();

    if (!connection) {
      return emptyAccountList;
    }

    const account: Account = { ...connection, ambientAlbum: null, id: createId(), name: "" };
    const list = { accounts: [account], activeId: account.id };

    write(list);
    return list;
  }

  // False when the TV refused to save the accounts.
  function write(list: AccountList): boolean {
    const previous = readStoredObject(storage, accountsKey);
    const previousAccounts = Array.isArray(previous?.accounts) ? previous.accounts : [];
    const storedAccount = (id: string) =>
      (previousAccounts as unknown[]).find((item): item is Record<string, unknown> =>
        Boolean(item && typeof item === "object" && (item as { id?: unknown }).id === id)
      ) ?? null;
    const saved = writeStoredValue(
      storage,
      accountsKey,
      keepUnknownFields(previous, {
        accounts: list.accounts.map((account) =>
          keepUnknownFields(storedAccount(account.id), account)
        ),
        activeId: list.activeId,
        version: Math.max(accountsSchemaVersion, readStoredVersion(previous))
      })
    );

    const active = list.accounts.find((account) => account.id === list.activeId);

    try {
      if (isConnected(active)) {
        legacy.save({ apiKey: active.apiKey, serverUrl: active.serverUrl });
      } else {
        storage.setItem(legacyConnectionKey, "");
      }
    } catch {
      // Only an older release reads it; the accounts above are what counts.
    }

    return saved;
  }

  function updateActive(change: (account: Account) => Account): boolean {
    const list = read();

    return write({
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
      const next = { accounts, activeId };

      write(next);
      return next;
    },
    save(settings) {
      const connection = normalizeConnectionSettings(settings);
      const list = read();
      const active = list.accounts.find((account) => account.id === list.activeId);

      if (!active) {
        const account: Account = { ...connection, ambientAlbum: null, id: createId(), name: "" };

        if (!write({ accounts: list.accounts.concat(account), activeId: account.id })) {
          throw savingFailed();
        }
        return;
      }

      // A different server or key may be a different person: forget the name
      // until it is known again.
      const sameAccount =
        active.serverUrl === connection.serverUrl && active.apiKey === connection.apiKey;

      const saved = updateActive((account) => ({
        ...account,
        ...connection,
        name: sameAccount ? account.name : ""
      }));

      if (!saved) {
        throw savingFailed();
      }
    },
    setAmbientAlbum(album) {
      updateActive((account) => ({ ...account, ambientAlbum: album }));
    },
    setName(name) {
      updateActive((account) => ({ ...account, name: name.trim() }));
    }
  };
}

// Settings' Save shows this instead of "Settings saved." (ADR 0025).
function savingFailed(): AppError {
  return new AppError("storage", "The TV refused to save the accounts.");
}

function createAccountId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
