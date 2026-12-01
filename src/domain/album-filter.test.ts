import { describe, expect, it } from "vitest";
import { testAlbum } from "../test/album";
import {
  filterAlbums,
  foldSearchText,
  isAlbumFilterActive,
  normalizeAlbumShowFilter
} from "./album-filter";
import { formatNoAlbumsMatch } from "../presentation/album-filter-labels";

const albums = [
  testAlbum({ id: "a", name: "Café in Paris", shared: true }),
  testAlbum({ id: "b", name: "Beach", description: "Summer at the coast" }),
  testAlbum({ id: "c", name: "Paris 2019" }),
  testAlbum({ id: "d", name: "Garden", shared: true })
];
const ids = (list: { id: string }[]) => list.map((album) => album.id);
const all = { pinnedIds: [] as string[], query: "", show: "all" as const };

describe("album filter", () => {
  it("folds case and accents", () => {
    expect(foldSearchText("Café ÉTÉ")).toBe("cafe ete");
  });

  it("keeps every album with no query and Show all", () => {
    expect(ids(filterAlbums(albums, all))).toEqual(["a", "b", "c", "d"]);
    expect(isAlbumFilterActive(all)).toBe(false);
    expect(isAlbumFilterActive({ query: "  ", show: "all" })).toBe(false);
  });

  it("finds every word in the name or description, ignoring case and accents", () => {
    expect(ids(filterAlbums(albums, { ...all, query: "paris" }))).toEqual(["a", "c"]);
    expect(ids(filterAlbums(albums, { ...all, query: "CAFE" }))).toEqual(["a"]);
    expect(ids(filterAlbums(albums, { ...all, query: "coast summer" }))).toEqual(["b"]);
    expect(ids(filterAlbums(albums, { ...all, query: "paris beach" }))).toEqual([]);
  });

  it("shows only pinned or shared albums, combined with the query", () => {
    expect(ids(filterAlbums(albums, { ...all, pinnedIds: ["c", "b"], show: "pinned" }))).toEqual([
      "b",
      "c"
    ]);
    expect(ids(filterAlbums(albums, { ...all, show: "shared" }))).toEqual(["a", "d"]);
    expect(ids(filterAlbums(albums, { ...all, query: "paris", show: "shared" }))).toEqual(["a"]);
  });

  it("reads an unknown Show value as all albums", () => {
    expect(normalizeAlbumShowFilter("shared")).toBe("shared");
    expect(normalizeAlbumShowFilter("mine")).toBe("all");
  });

  it("says what found nothing", () => {
    expect(formatNoAlbumsMatch({ query: " zoo ", show: "all" })).toBe("No albums match “zoo”.");
    expect(formatNoAlbumsMatch({ query: "", show: "pinned" })).toBe("No pinned albums.");
    expect(formatNoAlbumsMatch({ query: "zoo", show: "shared" })).toBe(
      "No shared albums match “zoo”."
    );
  });
});
