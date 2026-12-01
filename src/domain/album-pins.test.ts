import { describe, expect, it } from "vitest";
import { testAlbum } from "../test/album";
import {
  isAlbumPinned,
  keepPinsForAlbums,
  maxPinnedAlbums,
  normalizePinnedAlbumIds,
  orderPinnedAlbumsFirst
} from "./album-pins";

const albums = ["a", "b", "c", "d"].map((id) => testAlbum({ id, name: id.toUpperCase() }));
const ids = (list: { id: string }[]) => list.map((album) => album.id);

describe("pinned albums", () => {
  it("keeps only unique, non-empty ids from a stored list, up to the limit", () => {
    expect(normalizePinnedAlbumIds(null)).toEqual([]);
    expect(normalizePinnedAlbumIds("a")).toEqual([]);
    expect(normalizePinnedAlbumIds(["a", "", 3, null, "b", "a"])).toEqual(["a", "b"]);
    expect(
      normalizePinnedAlbumIds(Array.from({ length: maxPinnedAlbums + 5 }, (_, i) => `id-${i}`))
    ).toHaveLength(maxPinnedAlbums);
  });

  it("tells a pinned album from one that isn't", () => {
    expect(isAlbumPinned(["a", "c"], "c")).toBe(true);
    expect(isAlbumPinned(["c"], "a")).toBe(false);
  });

  it("drops pins for albums no longer in the library", () => {
    expect(keepPinsForAlbums(["gone", "c", "a"], albums)).toEqual(["c", "a"]);
  });

  it("puts pinned albums first, each group keeping the order given", () => {
    expect(ids(orderPinnedAlbumsFirst(albums, ["d", "b"]))).toEqual(["b", "d", "a", "c"]);
    expect(ids(orderPinnedAlbumsFirst(albums, []))).toEqual(["a", "b", "c", "d"]);
  });
});
