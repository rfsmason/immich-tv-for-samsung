import { describeAccount, type Account, type AccountList } from "../../domain/accounts";
import { requireElement, type SettingsSection } from "./settings-section";

// Settings › Accounts (#17): the Immich accounts saved on this TV, the one in
// use marked. OK on another switches to it; Add account starts a new one in
// Connection; Remove asks for a second OK. Reset this TV clears everything
// the app has stored (ADR 0025), also after a second OK. These act at once,
// not on Save.

export type AccountsSection = SettingsSection & {
  // Asks for a second OK before removing; true once it is confirmed.
  confirmRemove(button: HTMLElement): boolean;
  // Asks for a second OK before resetting the TV; true once it is confirmed.
  confirmReset(): boolean;
  render(list: AccountList): void;
  showStatus(message: string, state?: string): void;
};

export function createAccountsSection(
  documentRef: Document,
  readAccounts: () => AccountList
): AccountsSection {
  const panel = requireElement(documentRef, "settings-panel-accounts");
  const list = requireElement(documentRef, "accounts-list");
  const addButton = requireElement<HTMLButtonElement>(documentRef, "accounts-add");
  const status = requireElement(documentRef, "accounts-status");
  const resetButton = requireElement<HTMLButtonElement>(documentRef, "accounts-reset");

  function cancelReset(): void {
    resetButton.removeAttribute("data-confirm");
    resetButton.textContent = "Reset this TV";
  }

  function render(accounts: AccountList): void {
    list.textContent = "";
    accounts.accounts
      .filter((account) => account.serverUrl && account.apiKey)
      .forEach((account) =>
        list.appendChild(createRow(documentRef, account, account.id === accounts.activeId))
      );
  }

  function showStatus(message: string, state = "idle"): void {
    status.textContent = message;
    status.setAttribute("data-state", state);
  }

  return {
    button: requireElement<HTMLButtonElement>(documentRef, "settings-section-accounts"),
    confirmRemove(button) {
      if (button.getAttribute("data-confirm") === "true") {
        return true;
      }

      // Only one removal waits for its second OK at a time.
      Array.prototype.forEach.call(
        list.querySelectorAll("[data-confirm]"),
        (other: HTMLElement) => {
          other.removeAttribute("data-confirm");
          other.textContent = "Remove";
        }
      );
      cancelReset();
      button.setAttribute("data-confirm", "true");
      button.textContent = "OK again to remove";
      return false;
    },
    confirmReset() {
      if (resetButton.getAttribute("data-confirm") === "true") {
        return true;
      }

      render(readAccounts());
      resetButton.setAttribute("data-confirm", "true");
      resetButton.textContent = "OK again to reset";
      showStatus("This removes every account and setting from this TV.", "error");
      return false;
    },
    firstControl: () => list.querySelector<HTMLElement>(".focusable") ?? addButton,
    id: "accounts",
    panel,
    readAppSettings: () => ({}),
    render,
    showAppSettings() {
      render(readAccounts());
      cancelReset();
      showStatus("");
    },
    showStatus,
    // Account changes are made at once, so they never count as unsaved.
    snapshot: () => null
  };
}

function createRow(documentRef: Document, account: Account, active: boolean): HTMLElement {
  const row = documentRef.createElement("div");
  const switchButton = documentRef.createElement("button");
  const name = documentRef.createElement("span");
  const server = documentRef.createElement("span");
  const removeButton = documentRef.createElement("button");
  const label = describeAccount(account);

  row.className = "account-row";
  row.setAttribute("role", "listitem");
  switchButton.className = "focusable account-switch";
  switchButton.type = "button";
  switchButton.setAttribute("data-action", "switch-account");
  switchButton.setAttribute("data-account-id", account.id);
  switchButton.setAttribute(
    "aria-label",
    `${label.name}, ${label.server}${active ? ", in use" : ""}`
  );
  name.className = "account-name";
  name.textContent = label.name;
  server.className = "account-server";
  server.textContent = active ? `${label.server} · In use` : label.server;
  switchButton.appendChild(name);
  switchButton.appendChild(server);

  if (active) {
    switchButton.setAttribute("data-active", "true");
  }

  removeButton.className = "focusable compact-action account-remove";
  removeButton.type = "button";
  removeButton.textContent = "Remove";
  removeButton.setAttribute("data-action", "remove-account");
  removeButton.setAttribute("data-account-id", account.id);
  removeButton.setAttribute("aria-label", `Remove ${label.name}`);

  row.appendChild(switchButton);
  row.appendChild(removeButton);

  return row;
}
