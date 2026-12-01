import type { Album } from "../domain/album";
import { formatAlbumDateRange } from "./date-labels";

// The short lines that tell albums apart: when their photos were taken, how
// many there are, and whether the album is shared.

// A tile's second line: "Mar–Jun 2024 · 312 assets", or just the count for
// an album without dates.
export function formatAlbumTileInfo(
  album: Pick<Album, "assetCount" | "endDate" | "startDate">
): string {
  return joinInfo([formatAlbumDateRange(album), formatAlbumAssetCount(album.assetCount)]);
}

// The album screen's line under the name: "Mar–Jun 2024 · 312 assets · Shared".
export function formatAlbumHeaderInfo(
  album: Pick<Album, "assetCount" | "endDate" | "shared" | "startDate">
): string {
  return joinInfo([
    formatAlbumDateRange(album),
    formatAlbumAssetCount(album.assetCount),
    album.shared ? "Shared" : ""
  ]);
}

export function formatAlbumAssetCount(count: number): string {
  return count === 1 ? "1 asset" : `${count} assets`;
}

function joinInfo(parts: string[]): string {
  return parts.filter(Boolean).join(" · ");
}
