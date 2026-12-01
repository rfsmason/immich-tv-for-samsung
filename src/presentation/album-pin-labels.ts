import type { PinResult } from "../app/album-pins";
import { maxPinnedAlbums } from "../domain/album-pins";

// Why a pin didn't change, or null when it did.
export function formatPinResult(result: PinResult): string | null {
  if (result === "full") {
    return `You've pinned ${maxPinnedAlbums} albums, the most this TV keeps for one account. Unpin one first.`;
  }

  if (result === "unknown-account") {
    return "Pins are kept for each Immich user, and Immich didn't say which user this is. Check the connection, then try again.";
  }

  if (result === "not-saved") {
    return "Couldn't save the pin on this TV.";
  }

  return null;
}
