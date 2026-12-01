import type { Album } from "./album";

// Albums pinned on this TV, by album id, in the order they were pinned,
// kept for each Immich account (src/app/album-pins.ts). Pins stay on the
// TV; Immich is unchanged. Pinned albums come first in Albums, in the order
// Albums otherwise shows them.

// For each account. Pinning past it says so rather than dropping a pin.
export const maxPinnedAlbums = 200;

export function normalizePinnedAlbumIds(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const ids: string[] = [];

  value.forEach((id) => {
    if (typeof id === "string" && id && ids.indexOf(id) === -1 && ids.length < maxPinnedAlbums) {
      ids.push(id);
    }
  });

  return ids;
}

export function isAlbumPinned(pinnedIds: readonly string[], albumId: string): boolean {
  return pinnedIds.indexOf(albumId) !== -1;
}

// Drops pins for albums no longer in the library (deleted, or no longer
// shared with this account).
export function keepPinsForAlbums(
  pinnedIds: readonly string[],
  albums: readonly Album[]
): string[] {
  const albumIds: Record<string, true> = {};

  albums.forEach((album) => {
    albumIds[album.id] = true;
  });

  return pinnedIds.filter((id) => albumIds[id] === true);
}

// Pinned albums first, each group keeping the order it was given in.
export function orderPinnedAlbumsFirst(
  albums: readonly Album[],
  pinnedIds: readonly string[]
): Album[] {
  if (pinnedIds.length === 0) {
    return albums.slice();
  }

  const pinned = albums.filter((album) => isAlbumPinned(pinnedIds, album.id));
  const others = albums.filter((album) => !isAlbumPinned(pinnedIds, album.id));

  return pinned.concat(others);
}
