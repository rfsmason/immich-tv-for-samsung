import type { AlbumFilter, AlbumShowFilter } from "../domain/album-filter";

export const albumShowLabels: Record<AlbumShowFilter, string> = {
  all: "All albums",
  pinned: "Pinned",
  shared: "Shared"
};

// The Albums screen's message when the filter leaves no albums.
export function formatNoAlbumsMatch(filter: Pick<AlbumFilter, "query" | "show">): string {
  const query = filter.query.trim();
  const kind =
    filter.show === "all" ? "albums" : `${albumShowLabels[filter.show].toLowerCase()} albums`;

  return query ? `No ${kind} match “${query}”.` : `No ${kind}.`;
}
