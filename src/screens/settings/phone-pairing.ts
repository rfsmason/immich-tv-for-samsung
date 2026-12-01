import type { PairClient } from "../../api/pairing/pair-client";
import { createQrPath } from "../../presentation/qr-path";
import { requireElement } from "./settings-section";

// Settings › Connection › Pair with phone (ADR 0024): finds the pairing
// service beside the Immich server, shows its code and QR code in place of
// the connection fields, and waits for the phone. The key it receives goes
// into the API key field, for Test connection and Save as usual.

export type PairedAccount = { apiKey: string; serverUrl: string; userName: string };

export type PhonePairing = {
  close(): void;
  // Moves focus between the panel's buttons, or reports false at its end.
  focusByOffset(offset: number): boolean;
  isOpen(): boolean;
  open(serverUrl: string): void;
  // Starts again with a new code after one expired or failed.
  restart(): void;
};

type PhonePairingOptions = {
  client: PairClient;
  deviceName: string;
  documentRef: Document;
  // Pairing ended with a key.
  onPaired(account: PairedAccount): void;
  // No pairing service answered for this server.
  onUnavailable(message: string): void;
  // The connection panel the pairing replaces while it is open.
  panel: HTMLElement;
  setTimer?: (callback: () => void, ms: number) => number;
  clearTimer?: (id: number) => void;
};

// Failed checks in a row (network blips) before giving up on a code.
const maxFailedChecks = 5;

export function createPhonePairing(options: PhonePairingOptions): PhonePairing {
  const { documentRef, panel } = options;
  const root = requireElement(documentRef, "phone-pairing");
  const address = requireElement(documentRef, "phone-pairing-address");
  const code = requireElement(documentRef, "phone-pairing-code");
  const status = requireElement(documentRef, "phone-pairing-status");
  const qr = requireElement(documentRef, "phone-pairing-qr");
  const qrImage = qr.querySelector("svg");
  const restartButton = requireElement<HTMLButtonElement>(documentRef, "phone-pairing-restart");
  const cancelButton = requireElement<HTMLButtonElement>(documentRef, "phone-pairing-cancel");
  const setTimer = options.setTimer ?? ((callback, ms) => window.setTimeout(callback, ms));
  const clearTimer = options.clearTimer ?? ((id) => window.clearTimeout(id));
  let generation = 0;
  let timerId: number | null = null;
  let serverUrl = "";
  let hiddenSiblings: HTMLElement[] = [];

  function setStatus(message: string, state = "pending"): void {
    status.textContent = message;
    status.setAttribute("data-state", state);
  }

  function stopTimer(): void {
    if (timerId !== null) {
      clearTimer(timerId);
      timerId = null;
    }
  }

  function showPanel(): void {
    hiddenSiblings = [];
    Array.prototype.forEach.call(panel.children, (child: HTMLElement) => {
      if (child !== root && !child.hidden) {
        child.hidden = true;
        hiddenSiblings.push(child);
      }
    });
    root.hidden = false;
  }

  function hidePanel(): void {
    root.hidden = true;
    hiddenSiblings.forEach((child) => {
      child.hidden = false;
    });
    hiddenSiblings = [];
  }

  function showFailure(message: string): void {
    setStatus(message, "error");
    restartButton.hidden = false;
    restartButton.focus();
  }

  async function begin(): Promise<void> {
    const current = (generation += 1);

    stopTimer();
    restartButton.hidden = true;
    code.textContent = "";
    address.textContent = "";
    qr.hidden = true;
    setStatus("Looking for the pairing service…");
    cancelButton.focus();

    const serviceUrl = await options.client.find(serverUrl);

    if (current !== generation) {
      return;
    }

    if (!serviceUrl) {
      close();
      options.onUnavailable(
        "This server has no pairing service. Enter an API key, or set up the pairing service beside Immich."
      );
      return;
    }

    try {
      const pairing = await options.client.start(serviceUrl, options.deviceName);

      if (current !== generation) {
        return;
      }

      const qrPath = createQrPath(pairing.pairUrl);

      code.textContent = pairing.code;
      address.textContent = pairing.pairUrl
        .split("#")[0]!
        .replace(/^https?:\/\//, "")
        .replace(/\/$/, "");
      // The tile is a <div>: Chromium 63 has no hidden property on SVG.
      qrImage?.setAttribute("viewBox", `0 0 ${qrPath.size} ${qrPath.size}`);
      qrImage?.querySelector("path")?.setAttribute("d", qrPath.path);
      qr.hidden = false;
      setStatus("Waiting for your phone…");
      schedule(current, serviceUrl, pairing.pollSecret, pairing.pollIntervalMs, 0);
    } catch (error) {
      if (current === generation) {
        showFailure(error instanceof Error ? error.message : "Pairing couldn't start.");
      }
    }
  }

  function schedule(
    current: number,
    serviceUrl: string,
    pollSecret: string,
    intervalMs: number,
    failures: number
  ): void {
    timerId = setTimer(() => {
      timerId = null;
      void check(current, serviceUrl, pollSecret, intervalMs, failures);
    }, intervalMs);
  }

  async function check(
    current: number,
    serviceUrl: string,
    pollSecret: string,
    intervalMs: number,
    failures: number
  ): Promise<void> {
    try {
      const result = await options.client.poll(serviceUrl, pollSecret);

      if (current !== generation) {
        return;
      }

      if (result.status === "waiting") {
        schedule(current, serviceUrl, pollSecret, intervalMs, 0);
      } else if (result.status === "approved") {
        close();
        options.onPaired({
          apiKey: result.apiKey,
          serverUrl: result.serverUrl,
          userName: result.userName
        });
      } else {
        code.textContent = "";
        qr.hidden = true;
        showFailure("This code has expired.");
      }
    } catch {
      if (current !== generation) {
        return;
      }

      if (failures + 1 >= maxFailedChecks) {
        showFailure("The TV lost touch with the pairing service.");
      } else {
        schedule(current, serviceUrl, pollSecret, intervalMs, failures + 1);
      }
    }
  }

  function close(): void {
    generation += 1;
    stopTimer();
    hidePanel();
  }

  return {
    close,
    focusByOffset(offset) {
      const buttons = [restartButton, cancelButton].filter((button) => !button.hidden);
      const index = buttons.indexOf(documentRef.activeElement as HTMLButtonElement);
      const next = buttons[index + offset];

      if (!next) {
        return false;
      }

      next.focus();
      return true;
    },
    isOpen: () => !root.hidden,
    open(nextServerUrl) {
      serverUrl = nextServerUrl;
      showPanel();
      void begin();
    },
    restart() {
      if (!root.hidden) {
        void begin();
      }
    }
  };
}
