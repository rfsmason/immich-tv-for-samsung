import type { Album } from "./album";
import { isAlbumPinned } from "./album-pins";

// Narrowing the Albums grid: which albums to show, and text to find in their
// names and descriptions. Both apply to the albums already loaded; nothing
// is asked of Immich.

export type AlbumShowFilter = "all" | "pinned" | "shared";

export const albumShowFilters: readonly AlbumShowFilter[] = ["all", "pinned", "shared"];

export type AlbumFilter = {
  pinnedIds: readonly string[];
  query: string;
  show: AlbumShowFilter;
};

export function normalizeAlbumShowFilter(value: unknown): AlbumShowFilter {
  return albumShowFilters.find((filter) => filter === value) ?? "all";
}

// Lower case without accents, so "cafe" finds "Café".
export function foldSearchText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function readQueryWords(query: string): string[] {
  return foldSearchText(query)
    .split(/\s+/)
    .filter((word) => word.length > 0);
}

// The albums the filter keeps, in the order given. Every word of the query
// must appear in the album's name or description.
export function filterAlbums(albums: readonly Album[], filter: AlbumFilter): Album[] {
  const words = readQueryWords(filter.query);

  return albums.filter((album) => {
    if (filter.show === "pinned" && !isAlbumPinned(filter.pinnedIds, album.id)) {
      return false;
    }

    if (filter.show === "shared" && !album.shared) {
      return false;
    }

    if (words.length === 0) {
      return true;
    }

    const text = foldSearchText(`${album.name} ${album.description}`);

    return words.every((word) => text.indexOf(word) !== -1);
  });
}

export function isAlbumFilterActive(filter: Pick<AlbumFilter, "query" | "show">): boolean {
  return filter.show !== "all" || readQueryWords(filter.query).length > 0;
}
