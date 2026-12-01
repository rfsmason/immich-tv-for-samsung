// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AlbumService } from "../app/album-service";
import type { Album } from "../domain/album";
import { AppError } from "../errors/app-error";
import { remoteKeys } from "../platform/tizen/keys";
import { byId, loadAppMarkup, pressKey } from "../test/app-markup";
import { testAlbum } from "../test/album";
import type { AlbumPins } from "../app/album-pins";
import { testAlbumPins } from "../test/album-pins";
import {
  mountAlbumsScreen,
  type AlbumSortStore,
  type AlbumsScreenController
} from "./albums-screen";

function album(index: number, thumbnailAssetId: string | null = null): Album {
  return testAlbum({
    assetCount: index + 1,
    id: `album-${index}`,
    name: `Album ${index}`,
    thumbnailAssetId
  });
}

let screen: AlbumsScreenController | null = null;

function mount(
  loadAlbums: AlbumService["loadAlbums"],
  sortStore?: AlbumSortStore,
  pins?: AlbumPins
) {
  const onOpenAlbum = vi.fn();
  const onReturnToShell = vi.fn();
  const service = {
    loadAlbums: vi.fn(loadAlbums),
    loadThumbnailUrl: vi.fn(async (item: Album) =>
      item.thumbnailAssetId ? `blob:${item.id}` : null
    ),
    revokeThumbnailUrl: vi.fn()
  };

  screen = mountAlbumsScreen({
    onOpenAlbum,
    onReturnToShell,
    pins,
    service: service as unknown as AlbumService,
    sortStore
  });

  return { onOpenAlbum, onReturnToShell, service };
}

const tiles = () => byId("albums-grid").querySelectorAll("[data-album-index]");
const focusedIndex = () => document.activeElement?.getAttribute("data-album-index") ?? null;

beforeEach(() => {
  loadAppMarkup();
});

afterEach(() => {
  screen?.destroy();
  screen = null;
});

const names = () =>
  Array.from(tiles()).map((tile) => tile.querySelector(".album-name")?.textContent);

describe("Albums screen", () => {
  it("shows pinned albums first with a badge, and drops pins for deleted albums", async () => {
    const pins = testAlbumPins(["album-3", "deleted", "album-1"]);
    mount(async () => Array.from({ length: 4 }, (_, index) => album(index)), undefined, pins.pins);

    screen!.show();
    await vi.waitFor(() => expect(tiles()).toHaveLength(4));

    expect(names()).toEqual(["Album 1", "Album 3", "Album 0", "Album 2"]);
    expect(tiles()[0]?.querySelector(".album-pin-badge")).not.toBeNull();
    expect(tiles()[2]?.querySelector(".album-pin-badge")).toBeNull();
    expect(tiles()[0]?.getAttribute("aria-label")).toBe("Album 1, 2 assets, pinned");
    expect(pins.pinned()).toEqual(["album-3", "album-1"]);
  });

  it("shows a pin made elsewhere when shown again, keeping focus on the same album", async () => {
    const pins = testAlbumPins();
    mount(async () => Array.from({ length: 4 }, (_, index) => album(index)), undefined, pins.pins);

    screen!.show();
    await vi.waitFor(() => expect(tiles()).toHaveLength(4));
    screen!.focusContent();
    pressKey(remoteKeys.right);
    pressKey(remoteKeys.right);
    expect(focusedIndex()).toBe("2");

    // Pinned from the album's header while Albums was hidden.
    screen!.hide();
    pins.store.save(pins.scope, ["album-2"]);
    screen!.show();
    screen!.focusContent();

    expect(names()).toEqual(["Album 2", "Album 0", "Album 1", "Album 3"]);
    expect(focusedIndex()).toBe("0");
  });

  it("loads albums once when first shown, then renders a five-column grid", async () => {
    const albums = Array.from({ length: 12 }, (_, index) => album(index));
    const { service } = mount(async () => albums);

    screen!.show();
    expect(byId("albums-status").textContent).toBe("Loading albums...");
    await vi.waitFor(() => expect(tiles()).toHaveLength(12));

    expect(byId("albums-status").getAttribute("data-state")).toBe("success");
    expect(tiles()[0]?.getAttribute("aria-label")).toBe("Album 0, 1 asset");
    screen!.hide();
    screen!.show();
    expect(service.loadAlbums).toHaveBeenCalledTimes(1);
  });

  it("navigates the grid by remote and hands off to the shell", async () => {
    const albums = Array.from({ length: 18 }, (_, index) => album(index));
    const { onReturnToShell } = mount(async () => albums);

    screen!.show();
    await vi.waitFor(() => expect(tiles()).toHaveLength(18));
    screen!.focusContent();
    expect(focusedIndex()).toBe("0");

    // Six albums to a row, like every grid.
    pressKey(remoteKeys.right);
    pressKey(remoteKeys.down);
    expect(focusedIndex()).toBe("7");
    pressKey(remoteKeys.down);
    expect(focusedIndex()).toBe("13");
    pressKey(remoteKeys.up);
    pressKey(remoteKeys.up);
    expect(focusedIndex()).toBe("1");

    // Up from the top row reaches Sort; Down comes back to the same column.
    pressKey(remoteKeys.up);
    expect(document.activeElement).toBe(byId("albums-sort"));
    pressKey(remoteKeys.down);
    expect(focusedIndex()).toBe("1");

    pressKey(remoteKeys.left);
    pressKey(remoteKeys.left);
    expect(onReturnToShell).toHaveBeenCalledTimes(1);

    for (let step = 0; step < 5; step += 1) pressKey(remoteKeys.right);
    expect(focusedIndex()).toBe("5");
    pressKey(remoteKeys.right);
    expect(focusedIndex()).toBe("5");

    pressKey(remoteKeys.back);
    expect(onReturnToShell).toHaveBeenCalledTimes(2);
  });

  it("opens the focused album and restores that tile when shown again", async () => {
    const albums = Array.from({ length: 8 }, (_, index) => album(index));
    const { onOpenAlbum } = mount(async () => albums);

    screen!.show();
    await vi.waitFor(() => expect(tiles()).toHaveLength(8));
    screen!.focusContent();
    pressKey(remoteKeys.down);
    pressKey(remoteKeys.right);
    pressKey(remoteKeys.enter);

    expect(onOpenAlbum).toHaveBeenCalledWith(albums[7]);
    screen!.hide();
    screen!.show();
    screen!.focusContent();
    expect(focusedIndex()).toBe("7");
  });

  it("shows an untitled album with a neutral name", async () => {
    mount(async () => [album(0), { ...album(1), name: "" }]);

    screen!.show();
    await vi.waitFor(() => expect(tiles()).toHaveLength(2));

    expect(tiles()[1]?.getAttribute("aria-label")).toBe("Untitled album, 2 assets");
    expect(tiles()[1]?.querySelector(".album-name")?.textContent).toBe("Untitled album");
  });

  it("shows an empty library and leaves focus with the rail", async () => {
    const { onReturnToShell } = mount(async () => []);

    screen!.show();
    screen!.focusContent();
    await vi.waitFor(() =>
      expect(byId("albums-status").getAttribute("data-state")).not.toBe("pending")
    );

    expect(tiles()).toHaveLength(0);
    expect(byId("albums-status").textContent).toContain("No albums");
    screen!.focusContent();
    expect(onReturnToShell).toHaveBeenCalled();
  });

  it("shows albums in the saved order, and re-sorts and saves a new choice", async () => {
    const save = vi.fn();
    const albums = [
      { ...album(0), name: "Beach", assetCount: 5 },
      { ...album(1), name: "Alps", assetCount: 50 },
      { ...album(2), name: "City", assetCount: 20 }
    ];
    mount(async () => albums, { load: () => "name", save });
    const names = () =>
      Array.from(tiles()).map((tile) => tile.querySelector(".album-name")?.textContent);

    screen!.show();
    await vi.waitFor(() => expect(tiles()).toHaveLength(3));
    expect(names()).toEqual(["Alps", "Beach", "City"]);
    expect(byId("albums-sort").getAttribute("aria-label")).toBe("Sort: Name A–Z");

    screen!.focusContent();
    pressKey(remoteKeys.right);
    pressKey(remoteKeys.up);
    expect(document.activeElement).toBe(byId("albums-sort"));

    // Back closes the list unchanged.
    pressKey(remoteKeys.enter);
    expect(byId("albums-sort").getAttribute("aria-expanded")).toBe("true");
    pressKey(remoteKeys.back);
    expect(byId("albums-sort").getAttribute("aria-expanded")).toBe("false");
    expect(save).not.toHaveBeenCalled();

    // Name A–Z is the third choice; Most photos is the fourth.
    pressKey(remoteKeys.enter);
    pressKey(remoteKeys.down);
    pressKey(remoteKeys.enter);
    expect(save).toHaveBeenCalledWith("most-photos");
    expect(names()).toEqual(["Alps", "City", "Beach"]);
    expect(document.activeElement).toBe(byId("albums-sort"));
    expect(byId("albums-sort").getAttribute("aria-label")).toBe("Sort: Most photos");

    // A new order starts from the first album.
    pressKey(remoteKeys.down);
    expect(focusedIndex()).toBe("0");
  });

  it("jumps between letters with the channel keys when sorted by name", async () => {
    const named = ["Apple", "Avocado", "Banana", "Blueberry", "Cherry"].map((name, index) => ({
      ...album(index),
      name
    }));
    mount(async () => named, { load: () => "name", save: vi.fn() });

    screen!.show();
    await vi.waitFor(() => expect(tiles()).toHaveLength(5));
    screen!.focusContent();

    pressKey(remoteKeys.channelDown);
    expect(focusedIndex()).toBe("2");
    pressKey(remoteKeys.channelDown);
    expect(focusedIndex()).toBe("4");
    pressKey(remoteKeys.channelUp);
    expect(focusedIndex()).toBe("2");
    pressKey(remoteKeys.right);
    pressKey(remoteKeys.channelUp);
    expect(focusedIndex()).toBe("2");
  });

  it("reports an error, leaves focus with the rail, and recovers on refresh", async () => {
    let attempt = 0;
    const albums = [album(0), album(1)];
    const { onReturnToShell, service } = mount(async () => {
      attempt += 1;
      if (attempt === 1)
        throw new AppError("permission", "Refused.", { feature: "Albums", status: 403 });
      return albums;
    });

    screen!.show();
    await vi.waitFor(() => expect(byId("albums-status").getAttribute("data-state")).toBe("error"));
    expect(byId("albums-status").textContent).toContain("not allowed to show Albums");

    screen!.focusContent();
    expect(onReturnToShell).toHaveBeenCalled();
    screen!.refresh();
    await vi.waitFor(() => expect(tiles()).toHaveLength(2));
    expect(service.loadAlbums).toHaveBeenCalledTimes(2);
    screen!.focusContent();
    expect(focusedIndex()).toBe("0");
  });

  it("loads covers near focus and revokes them when hidden", async () => {
    const albums = [album(0, "cover-0"), album(1)];
    const { service } = mount(async () => albums);

    screen!.show();
    await vi.waitFor(() =>
      expect(byId("albums-grid").querySelector("img.album-cover")).not.toBeNull()
    );

    screen!.hide();
    expect(service.revokeThumbnailUrl).toHaveBeenCalledWith("blob:album-0");
  });

  it("ignores a late response after it is hidden", async () => {
    let resolve!: (albums: Album[]) => void;
    mount(
      () =>
        new Promise((done) => {
          resolve = done;
        })
    );

    screen!.show();
    screen!.hide();
    resolve([album(0)]);
    await Promise.resolve();
    await Promise.resolve();

    expect(tiles()).toHaveLength(0);
  });
});
