import type { Album } from "../../domain/album";
import { formatAlbumName } from "../../presentation/album-labels";

// An album as a remote-focusable square tile: its cover, or its initial
// until the cover loads, under its name and asset count, with a pin badge
// when it is pinned. The Albums screen and Search's album picker use it.

export function albumTileLabel(album: Album, pinned = false): string {
  const label = `${formatAlbumName(album)}, ${formatAssetCount(album.assetCount)}`;

  return pinned ? `${label}, pinned` : label;
}

export function createAlbumTile(
  documentRef: Document,
  album: Album,
  pinned = false
): HTMLButtonElement {
  const tile = documentRef.createElement("button");
  tile.className = "focusable album-tile";
  tile.type = "button";
  tile.setAttribute("aria-label", albumTileLabel(album, pinned));

  const placeholder = documentRef.createElement("span");
  placeholder.className = "album-cover-placeholder";
  placeholder.textContent = readAlbumInitial(album.name);
  tile.appendChild(placeholder);

  const meta = documentRef.createElement("span");
  meta.className = "album-meta";

  const name = documentRef.createElement("span");
  name.className = "album-name";
  name.textContent = formatAlbumName(album);
  meta.appendChild(name);

  const count = documentRef.createElement("span");
  count.className = "album-count";
  count.textContent = formatAssetCount(album.assetCount);
  meta.appendChild(count);

  tile.appendChild(meta);

  if (pinned) {
    tile.setAttribute("data-pinned", "true");
    tile.appendChild(createPinBadge(documentRef));
  }

  return tile;
}

// Shows a loaded cover over a blurred copy of itself, replacing the initial,
// or swaps the image of a cover already shown.
export function setAlbumTileCover(tile: HTMLElement, url: string): void {
  const existingCover = tile.querySelector(".album-cover");

  if (existingCover) {
    existingCover.setAttribute("src", url);
    return;
  }

  const documentRef = tile.ownerDocument;
  const stage = documentRef.createElement("span");
  stage.className = "album-cover-stage";

  const backdrop = documentRef.createElement("img");
  backdrop.alt = "";
  backdrop.className = "album-cover-backdrop";
  backdrop.decoding = "async";
  backdrop.src = url;
  backdrop.setAttribute("aria-hidden", "true");
  stage.appendChild(backdrop);

  const image = documentRef.createElement("img");
  image.alt = "";
  image.className = "album-cover";
  image.decoding = "async";
  image.src = url;
  image.setAttribute("aria-hidden", "true");
  stage.appendChild(image);

  const placeholder = tile.querySelector(".album-cover-placeholder");

  if (placeholder) {
    tile.replaceChild(stage, placeholder);
  }
}

function createPinBadge(documentRef: Document): HTMLElement {
  const badge = documentRef.createElement("span");
  const svgNamespace = "http://www.w3.org/2000/svg";
  const icon = documentRef.createElementNS(svgNamespace, "svg");
  const path = documentRef.createElementNS(svgNamespace, "path");

  badge.className = "album-pin-badge";
  badge.setAttribute("aria-hidden", "true");
  icon.setAttribute("viewBox", "0 0 24 24");
  path.setAttribute(
    "d",
    "M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z"
  );
  icon.appendChild(path);
  badge.appendChild(icon);

  return badge;
}

function formatAssetCount(count: number): string {
  return count === 1 ? "1 asset" : `${count} assets`;
}

function readAlbumInitial(name: string): string {
  const trimmed = name.trim();

  return trimmed ? trimmed.charAt(0).toUpperCase() : "A";
}
