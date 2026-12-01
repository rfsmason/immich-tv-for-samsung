import type { AlbumPins } from "../app/album-pins";
import type { AlbumService } from "../app/album-service";
import type { Album } from "../domain/album";
import {
  albumSortOrders,
  defaultAlbumSortOrder,
  findAlbumGroupJump,
  normalizeAlbumSortOrder,
  sortAlbums,
  type AlbumSortOrder
} from "../domain/album-sort";
import {
  albumShowFilters,
  filterAlbums,
  isAlbumFilterActive,
  normalizeAlbumShowFilter,
  type AlbumShowFilter
} from "../domain/album-filter";
import { isAlbumPinned, orderPinnedAlbumsFirst } from "../domain/album-pins";
import { toUserMessage } from "../errors/app-error";
import { getNextGridIndex, isGridRowEnd, type GridDirection } from "../navigation/grid-navigation";
import { getKeyCode, readChannelDirection, remoteKeys } from "../platform/tizen/keys";
import { albumShowLabels, formatNoAlbumsMatch } from "../presentation/album-filter-labels";
import { albumSortLabels } from "../presentation/album-sort-labels";
import {
  calculateRenderedAssetWindow,
  calculateThumbnailRetentionWindow,
  type AssetIndexWindow,
  type RenderedAssetWindow,
  gridRenderRows,
  gridThumbnailRows
} from "./album-assets-window";
import { albumTileLabel, createAlbumTile, setAlbumTileCover } from "./albums/album-tile";
import { getAlbumStatus } from "./albums-state";
import { createGridSpacer, focusWithoutPageScroll, scrollIntoContainer } from "./grid-presentation";
import { mountSettingsDropdown, type SettingsDropdown } from "./settings/settings-dropdown";
import {
  beginAsyncGeneration,
  invalidateAsyncGeneration,
  isCurrentGeneration
} from "./async-generation";

// Six per row, matching every grid and Home's tile size.
const columnCount = 6;

type AlbumsScreenElements = {
  find: HTMLInputElement;
  grid: HTMLElement;
  root: HTMLElement;
  show: HTMLButtonElement;
  sort: HTMLButtonElement;
  status: HTMLElement;
};

// Keys a TV's on-screen keyboard sends when it closes: Done and Cancel.
const keyboardDoneKeyCodes = [65376, 65385];

// Where the Albums screen keeps its sort order between visits (the TV's app
// settings).
export type AlbumSortStore = {
  load(): AlbumSortOrder;
  save(order: AlbumSortOrder): void;
};

type AlbumsScreenOptions = {
  documentRef?: Document;
  onOpenAlbum(album: Album): void;
  onReturnToShell?(): void;
  // The account's pinned albums, shown first; none without them.
  pins?: AlbumPins;
  service: AlbumService;
  sortStore?: AlbumSortStore;
};

type AlbumsScreenState = {
  // A refresh asked for while Albums was hidden; it runs on the next show.
  refreshPending: boolean;
  // The albums as the grid shows them: filtered, pinned first, then in the
  // chosen order.
  albums: Album[];
  // The albums as Immich listed them, kept to sort again.
  loadedAlbums: Album[];
  sortOrder: AlbumSortOrder;
  pinnedIds: string[];
  // Text to find in names and descriptions, and which albums to show. Both
  // last while the app runs.
  query: string;
  showFilter: AlbumShowFilter;
  contentFocusRequested: boolean;
  focusedIndex: number;
  hasLoaded: boolean;
  loadGeneration: number;
  loading: boolean;
  preferredColumn: number;
  retainedThumbnailAlbumIds: Record<string, true>;
  thumbnailRequests: Record<string, number>;
  thumbnailUrls: Record<string, string>;
};

export type AlbumsScreenController = {
  destroy(): void;
  focusContent(): void;
  hide(): void;
  refresh(): void;
  show(): void;
};

export function mountAlbumsScreen(options: AlbumsScreenOptions): AlbumsScreenController {
  const documentRef = options.documentRef || document;
  const elements = readElements(documentRef);
  const state: AlbumsScreenState = {
    refreshPending: false,
    albums: [],
    loadedAlbums: [],
    sortOrder: normalizeAlbumSortOrder(options.sortStore?.load() ?? defaultAlbumSortOrder),
    pinnedIds: [],
    query: "",
    showFilter: "all",
    contentFocusRequested: false,
    focusedIndex: 0,
    hasLoaded: false,
    loadGeneration: 0,
    loading: false,
    preferredColumn: 0,
    retainedThumbnailAlbumIds: {},
    thumbnailRequests: {},
    thumbnailUrls: {}
  };

  // The Sort drop-down above the grid (the app's shared drop-down). Choosing
  // an order re-sorts the loaded albums, saves the choice, and keeps focus on
  // the control.
  const sort = mountSettingsDropdown({
    control: elements.sort,
    name: "Sort",
    onChange() {
      applySortOrder(normalizeAlbumSortOrder(sort.value()), elements, options, state);
    },
    options: albumSortOrders.map((order) => ({ label: albumSortLabels[order], value: order }))
  });

  sort.setValue(state.sortOrder);

  // The Show drop-down: all albums, pinned or shared ones.
  const show = mountSettingsDropdown({
    control: elements.show,
    name: "Show",
    onChange() {
      state.showFilter = normalizeAlbumShowFilter(show.value());
      applyFilter(elements, options, state);
    },
    options: albumShowFilters.map((filter) => ({ label: albumShowLabels[filter], value: filter }))
  });

  show.setValue(state.showFilter);
  stopFindEntry(documentRef, elements.find);

  const handleFindInput = () => {
    state.query = elements.find.value;
    applyFilter(elements, options, state);
  };
  const handleFindBlur = () => {
    stopFindEntry(documentRef, elements.find);
  };
  const dropdowns = { show, sort };

  const handleDocumentKeydown = (event: KeyboardEvent) => {
    if (elements.root.hidden) {
      return;
    }

    if (handleHeaderKeydown(event, documentRef, elements, options, state, dropdowns)) {
      return;
    }

    handleKeydown(event, documentRef, elements, options, state, sort);
  };
  const handleGridClick = (event: MouseEvent) => {
    if (elements.root.hidden) {
      return;
    }

    handleAlbumClick(event, elements, options, state);
  };
  const handleGridKeydown = (event: KeyboardEvent) => {
    if (elements.root.hidden) {
      return;
    }

    handleAlbumGridKeydown(event, elements, options, state);
  };

  documentRef.addEventListener("keydown", handleDocumentKeydown);
  elements.grid.addEventListener("click", handleGridClick);
  elements.grid.addEventListener("keydown", handleGridKeydown);
  elements.find.addEventListener("input", handleFindInput);
  elements.find.addEventListener("blur", handleFindBlur);

  return {
    destroy() {
      documentRef.removeEventListener("keydown", handleDocumentKeydown);
      elements.find.removeEventListener("input", handleFindInput);
      elements.find.removeEventListener("blur", handleFindBlur);
      stopFindEntry(documentRef, elements.find);
      elements.grid.removeEventListener("click", handleGridClick);
      elements.grid.removeEventListener("keydown", handleGridKeydown);
      invalidateAsyncGeneration(state);
      state.loading = false;
      revokeThumbnails(options, state);
    },
    focusContent() {
      state.contentFocusRequested = true;

      if (state.albums.length > 0) {
        renderAlbumWindow(elements, state);
        focusCurrentAlbum(elements, state);
        loadThumbnailsNearFocus(elements, options, state, state.loadGeneration);
        return;
      }

      // Albums loaded but all filtered out: focus goes to Find, to change it.
      if (state.loadedAlbums.length > 0) {
        focusWithoutPageScroll(elements.find);
        return;
      }

      // Still loading: hold focus on the screen until the first album can
      // take it. Loaded but empty: focus stays with the left rail.
      if (state.loading) {
        elements.root.focus();
      } else {
        options.onReturnToShell?.();
      }
    },
    hide() {
      sort.close();
      show.close();
      stopFindEntry(documentRef, elements.find);
      invalidateAsyncGeneration(state);
      state.loading = false;
      elements.root.hidden = true;
      state.contentFocusRequested = false;
      revokeThumbnails(options, state);
    },
    // Reloads the albums without moving focus (the rail's Refresh).
    refresh() {
      if (elements.root.hidden) {
        state.refreshPending = true;
        return;
      }

      loadAlbums(elements, options, state, false);
    },
    show() {
      elements.root.hidden = false;

      if (state.refreshPending) {
        state.refreshPending = false;
        loadAlbums(elements, options, state, false);
        return;
      }

      if (state.loadedAlbums.length > 0) {
        applyPins(options, state);
        renderAlbums(elements, options, state, state.loadGeneration, state.contentFocusRequested);
        return;
      }

      if (!state.hasLoaded && !state.loading) {
        loadAlbums(elements, options, state, false);
        return;
      }

      if (state.hasLoaded) {
        renderAlbums(elements, options, state, state.loadGeneration, state.contentFocusRequested);
        return;
      }

      focusCurrentAlbum(elements, state);
    }
  };
}

function readElements(documentRef: Document): AlbumsScreenElements {
  return {
    find: requireElement<HTMLInputElement>(documentRef, "albums-find"),
    grid: requireElement(documentRef, "albums-grid"),
    root: requireElement(documentRef, "albums-screen"),
    show: requireElement<HTMLButtonElement>(documentRef, "albums-show"),
    sort: requireElement<HTMLButtonElement>(documentRef, "albums-sort"),
    status: requireElement(documentRef, "albums-status")
  };
}

function requireElement<T extends HTMLElement>(documentRef: Document, id: string): T {
  const element = documentRef.getElementById(id);

  if (!element) {
    throw new Error(`Missing required element: ${id}`);
  }

  return element as T;
}

async function loadAlbums(
  elements: AlbumsScreenElements,
  options: AlbumsScreenOptions,
  state: AlbumsScreenState,
  shouldFocus = true
): Promise<void> {
  const generation = beginAsyncGeneration(state);

  state.loading = true;
  state.focusedIndex = 0;
  state.preferredColumn = 0;
  setStatus(elements, "Loading albums...", "pending");
  elements.grid.textContent = "";
  revokeThumbnails(options, state);

  try {
    // The account, for its pins, alongside its albums: one cached request.
    const [albums] = await Promise.all([options.service.loadAlbums(), options.pins?.identify()]);

    if (!isCurrentGeneration(state, generation) || elements.root.hidden) {
      return;
    }

    state.hasLoaded = true;
    state.loadedAlbums = albums;
    // A new list starts from its first album, not the one focused before.
    state.albums = [];
    applyPins(options, state);
    // Content focus requested while loading (for example from Home's See more)
    // moves to the first album, unless the user has since left the screen.
    const focusRequested =
      state.contentFocusRequested &&
      elements.root.contains(elements.root.ownerDocument.activeElement);
    renderAlbums(elements, options, state, generation, shouldFocus || focusRequested);
  } catch (error) {
    if (!isCurrentGeneration(state, generation) || elements.root.hidden) {
      return;
    }

    state.hasLoaded = true;
    state.loadedAlbums = [];
    state.albums = [];
    elements.grid.textContent = "";
    setStatus(elements, toUserMessage(error), "error");
    returnFocusToRailIfOwned(elements, options);
  } finally {
    if (isCurrentGeneration(state, generation)) {
      state.loading = false;
    }
  }
}

function renderAlbums(
  elements: AlbumsScreenElements,
  options: AlbumsScreenOptions,
  state: AlbumsScreenState,
  generation: number,
  shouldFocus = true
): void {
  if (state.albums.length === 0 && state.loadedAlbums.length > 0) {
    // The filter left nothing: say so, and keep focus where it is (usually
    // Find, while typing).
    elements.grid.textContent = "";
    setStatus(elements, formatNoAlbumsMatch({ query: state.query, show: state.showFilter }));
    if (shouldFocus) {
      focusWithoutPageScroll(elements.find);
    }
    return;
  }

  if (state.albums.length === 0) {
    elements.grid.textContent = "";
    const status = getAlbumStatus(state.albums);

    setStatus(elements, status.message, status.state);
    returnFocusToRailIfOwned(elements, options);
    return;
  }

  const status = getAlbumStatus(state.albums);

  if (isAlbumFilterActive({ query: state.query, show: state.showFilter })) {
    setStatus(elements, `${state.albums.length} of ${state.loadedAlbums.length} albums`, "success");
  } else {
    setStatus(elements, status.message, status.state);
  }
  renderAlbumWindow(elements, state);
  if (shouldFocus) {
    focusCurrentAlbum(elements, state);
  }
  loadThumbnailsNearFocus(elements, options, state, generation);
}

// Orders the loaded albums with the account's pins, dropping its pins for
// albums no longer in its library. Focus stays on the album it was on.
function applyPins(options: AlbumsScreenOptions, state: AlbumsScreenState): void {
  const pinnedIds = options.pins?.keepFor(state.loadedAlbums) ?? [];
  const focusedId = state.albums[state.focusedIndex]?.id;

  state.pinnedIds = pinnedIds;
  arrangeAlbums(state);

  const focusedIndex = focusedId ? findAlbumIndex(state.albums, focusedId) : -1;

  if (focusedIndex !== -1 && focusedIndex !== state.focusedIndex) {
    state.focusedIndex = focusedIndex;
    state.preferredColumn = focusedIndex % columnCount;
  }
}

// The albums the grid shows: the filter's, pinned first, in the chosen order.
function arrangeAlbums(state: AlbumsScreenState): void {
  state.albums = filterAlbums(
    orderPinnedAlbumsFirst(sortAlbums(state.loadedAlbums, state.sortOrder), state.pinnedIds),
    { pinnedIds: state.pinnedIds, query: state.query, show: state.showFilter }
  );
}

// Applies a changed Find text or Show choice from the first album, leaving
// focus where it is.
function applyFilter(
  elements: AlbumsScreenElements,
  options: AlbumsScreenOptions,
  state: AlbumsScreenState
): void {
  if (!state.hasLoaded) {
    return;
  }

  arrangeAlbums(state);
  state.focusedIndex = 0;
  state.preferredColumn = 0;
  elements.grid.scrollTop = 0;
  renderAlbums(elements, options, state, state.loadGeneration, false);
}

function findAlbumIndex(albums: Album[], albumId: string): number {
  for (let index = 0; index < albums.length; index += 1) {
    if (albums[index]?.id === albumId) {
      return index;
    }
  }

  return -1;
}

function renderAlbumWindow(elements: AlbumsScreenElements, state: AlbumsScreenState): void {
  const window = calculateRenderedAssetWindow({
    columnCount,
    focusedIndex: state.focusedIndex,
    itemCount: state.albums.length,
    rowsAfter: gridRenderRows.after,
    rowsBefore: gridRenderRows.before
  });

  elements.grid.textContent = "";

  if (window.topSpacerRows > 0) {
    elements.grid.appendChild(
      createGridSpacer(
        elements.root.ownerDocument,
        "album-grid-spacer",
        "--album-spacer-rows",
        window.topSpacerRows
      )
    );
  }

  for (let index = window.startIndex; index < window.endIndex; index += 1) {
    const album = state.albums[index];

    if (!album) {
      continue;
    }

    const tile = createAlbumTile(
      elements.root.ownerDocument,
      album,
      isAlbumPinned(state.pinnedIds, album.id)
    );

    tile.setAttribute("data-album-index", String(index));
    tile.setAttribute("data-action", "open-album");
    elements.grid.appendChild(tile);
  }

  if (window.bottomSpacerRows > 0) {
    elements.grid.appendChild(
      createGridSpacer(
        elements.root.ownerDocument,
        "album-grid-spacer",
        "--album-spacer-rows",
        window.bottomSpacerRows
      )
    );
  }

  restoreRenderedThumbnails(elements, state, window);
}

function handleAlbumClick(
  event: MouseEvent,
  elements: AlbumsScreenElements,
  options: AlbumsScreenOptions,
  state: AlbumsScreenState
): void {
  openAlbumFromTarget(event, elements, options, state);
}

function handleAlbumGridKeydown(
  event: KeyboardEvent,
  elements: AlbumsScreenElements,
  options: AlbumsScreenOptions,
  state: AlbumsScreenState
): void {
  const keyCode = getKeyCode(event);

  if (keyCode !== remoteKeys.enter && event.key !== " " && event.key !== "Spacebar") {
    return;
  }

  if (openAlbumFromTarget(event, elements, options, state)) {
    event.stopPropagation();
  }
}

function openAlbumFromTarget(
  event: Event,
  elements: AlbumsScreenElements,
  options: AlbumsScreenOptions,
  state: AlbumsScreenState
): boolean {
  const target = event.target as HTMLElement | null;
  const tile = target?.closest<HTMLElement>("[data-album-index]");

  if (!tile || !elements.grid.contains(tile)) {
    return false;
  }

  const index = Number(tile.getAttribute("data-album-index"));
  const album = Number.isFinite(index) ? state.albums[index] : null;

  if (!album) {
    return false;
  }

  event.preventDefault();
  state.focusedIndex = index;
  state.preferredColumn = index % columnCount;
  tile.focus();
  options.onOpenAlbum(album);
  return true;
}

// Sorts the loaded albums in a newly chosen order, from the first album,
// and remembers the choice. Focus stays on the Sort control.
function applySortOrder(
  order: AlbumSortOrder,
  elements: AlbumsScreenElements,
  options: AlbumsScreenOptions,
  state: AlbumsScreenState
): void {
  if (order === state.sortOrder) {
    return;
  }

  state.sortOrder = order;
  options.sortStore?.save(order);
  arrangeAlbums(state);
  state.focusedIndex = 0;
  state.preferredColumn = 0;

  if (state.albums.length > 0) {
    elements.grid.scrollTop = 0;
    renderAlbumWindow(elements, state);
    loadThumbnailsNearFocus(elements, options, state, state.loadGeneration);
  }
}

// Keys for the controls above the grid, left to right: Find, Show and
// Sort. An open list takes every key (Back closes it unchanged). Left and
// Right move between the controls, Left from Find reaches the rail, and Down
// returns to the first row. OK on Find turns on typing, so the TV keyboard
// only opens on request (as in Settings); OK, Back or the keyboard's Done
// turns it off again, keeping the text. Back on Find clears its text, then
// goes to the rail. Returns true when it used the key.
function handleHeaderKeydown(
  event: KeyboardEvent,
  documentRef: Document,
  elements: AlbumsScreenElements,
  options: AlbumsScreenOptions,
  state: AlbumsScreenState,
  dropdowns: { show: SettingsDropdown; sort: SettingsDropdown }
): boolean {
  const keyCode = getKeyCode(event);
  const openDropdown = dropdowns.show.isOpen()
    ? dropdowns.show
    : dropdowns.sort.isOpen()
      ? dropdowns.sort
      : null;

  if (openDropdown) {
    event.preventDefault();
    openDropdown.handleKey(keyCode);
    return true;
  }

  const controls: HTMLElement[] = [elements.find, elements.show, elements.sort];
  const position = controls.indexOf(documentRef.activeElement as HTMLElement);

  if (position === -1) {
    return false;
  }

  if (position === 0 && elements.find.hasAttribute("data-editing")) {
    if (
      keyCode === remoteKeys.enter ||
      keyCode === remoteKeys.back ||
      keyboardDoneKeyCodes.indexOf(keyCode) !== -1
    ) {
      event.preventDefault();
      stopFindEntry(documentRef, elements.find);
      return true;
    }

    // Typing and moving along the text stay with the field.
    if (keyCode !== remoteKeys.up && keyCode !== remoteKeys.down) {
      return true;
    }

    stopFindEntry(documentRef, elements.find);
  }

  if (keyCode === remoteKeys.enter) {
    event.preventDefault();

    if (position === 0) {
      startFindEntry(documentRef, elements.find);
    } else {
      (position === 1 ? dropdowns.show : dropdowns.sort).open();
    }

    return true;
  }

  if (keyCode === remoteKeys.down) {
    event.preventDefault();

    if (state.albums.length > 0) {
      state.focusedIndex = Math.min(state.preferredColumn, state.albums.length - 1);
      renderAlbumWindow(elements, state);
      focusCurrentAlbum(elements, state);
      loadThumbnailsNearFocus(elements, options, state, state.loadGeneration);
    }

    return true;
  }

  if (keyCode === remoteKeys.left) {
    event.preventDefault();

    if (position > 0) {
      focusWithoutPageScroll(controls[position - 1]!);
    } else {
      options.onReturnToShell?.();
    }

    return true;
  }

  if (keyCode === remoteKeys.right) {
    event.preventDefault();

    if (position < controls.length - 1) {
      focusWithoutPageScroll(controls[position + 1]!);
    }

    return true;
  }

  if (keyCode === remoteKeys.back) {
    event.preventDefault();

    if (position === 0 && elements.find.value) {
      elements.find.value = "";
      state.query = "";
      applyFilter(elements, options, state);
    } else {
      options.onReturnToShell?.();
    }

    return true;
  }

  if (keyCode === remoteKeys.up) {
    event.preventDefault();
    return true;
  }

  return false;
}

// Typing into Find: the field takes text and the page is held at its full
// size while the TV keyboard covers part of it (as in Settings).
function startFindEntry(documentRef: Document, input: HTMLInputElement): void {
  input.readOnly = false;
  input.setAttribute("inputmode", "text");
  input.setAttribute("data-editing", "true");
  documentRef.documentElement.classList.add("text-entry-active");
  documentRef.body.classList.add("text-entry-active");
}

function stopFindEntry(documentRef: Document, input: HTMLInputElement): void {
  input.readOnly = true;
  input.setAttribute("inputmode", "none");
  input.removeAttribute("data-editing");
  documentRef.documentElement.classList.remove("text-entry-active");
  documentRef.body.classList.remove("text-entry-active");
}

function handleKeydown(
  event: KeyboardEvent,
  documentRef: Document,
  elements: AlbumsScreenElements,
  options: AlbumsScreenOptions,
  state: AlbumsScreenState,
  sort: SettingsDropdown
): void {
  const keyCode = getKeyCode(event);

  if (keyCode === remoteKeys.back) {
    event.preventDefault();
    if (options.onReturnToShell) {
      options.onReturnToShell();
      return;
    }

    setStatus(elements, "Albums is the first screen.");
    elements.root.focus();
    return;
  }

  if (keyCode === remoteKeys.enter) {
    const focusedAlbum = getFocusedAlbum(documentRef, elements, state);

    if (focusedAlbum) {
      event.preventDefault();
      options.onOpenAlbum(focusedAlbum);
    }

    return;
  }

  if (state.albums.length === 0) {
    return;
  }

  if (!isAlbumsScreenNavigationActive(documentRef, elements)) {
    return;
  }

  // CH ▲/▼ jump to the previous or next year, or letter, in the chosen order.
  const channelDirection = readChannelDirection(keyCode);

  if (channelDirection) {
    event.preventDefault();
    jumpToAlbum(
      findAlbumGroupJump(state.albums, state.sortOrder, state.focusedIndex, channelDirection),
      elements,
      options,
      state
    );
    return;
  }

  // Up from the first row reaches the Sort control.
  if (keyCode === remoteKeys.up && state.focusedIndex < columnCount) {
    event.preventDefault();
    state.preferredColumn = state.focusedIndex % columnCount;
    focusWithoutPageScroll(sort.control);
    return;
  }

  if (
    keyCode === remoteKeys.left ||
    keyCode === remoteKeys.right ||
    keyCode === remoteKeys.up ||
    keyCode === remoteKeys.down
  ) {
    event.preventDefault();
    moveFocus(keyCode, elements, options, state);
  }
}

function isAlbumsScreenNavigationActive(
  documentRef: Document,
  elements: AlbumsScreenElements
): boolean {
  const activeElement = documentRef.activeElement;

  return Boolean(activeElement && elements.grid.contains(activeElement));
}

function moveFocus(
  keyCode: number,
  elements: AlbumsScreenElements,
  options: AlbumsScreenOptions,
  state: AlbumsScreenState
): void {
  if (
    keyCode === remoteKeys.left &&
    state.focusedIndex % columnCount === 0 &&
    options.onReturnToShell
  ) {
    options.onReturnToShell();
    return;
  }

  if (keyCode === remoteKeys.up && state.focusedIndex < columnCount) {
    return;
  }

  if (
    keyCode === remoteKeys.right &&
    isGridRowEnd({
      columnCount,
      currentIndex: state.focusedIndex,
      itemCount: state.albums.length
    })
  ) {
    return;
  }

  const result = getNextGridIndex({
    columnCount,
    currentIndex: state.focusedIndex,
    direction: readDirection(keyCode),
    itemCount: state.albums.length,
    preferredColumn: state.preferredColumn
  });

  state.focusedIndex = result.index;
  state.preferredColumn = result.preferredColumn;
  renderAlbumWindow(elements, state);
  focusCurrentAlbum(elements, state);
  loadThumbnailsNearFocus(elements, options, state, state.loadGeneration);
}

function jumpToAlbum(
  index: number,
  elements: AlbumsScreenElements,
  options: AlbumsScreenOptions,
  state: AlbumsScreenState
): void {
  if (index === state.focusedIndex) {
    return;
  }

  state.focusedIndex = index;
  state.preferredColumn = index % columnCount;
  renderAlbumWindow(elements, state);
  focusCurrentAlbum(elements, state);
  loadThumbnailsNearFocus(elements, options, state, state.loadGeneration);
}

// With nothing left to focus on the screen (empty or failed), focus returns
// to the left rail rather than being lost.
function returnFocusToRailIfOwned(
  elements: AlbumsScreenElements,
  options: AlbumsScreenOptions
): void {
  if (elements.root.contains(elements.root.ownerDocument.activeElement)) {
    options.onReturnToShell?.();
  }
}

function readDirection(keyCode: number): GridDirection {
  if (keyCode === remoteKeys.left) {
    return "left";
  }

  if (keyCode === remoteKeys.right) {
    return "right";
  }

  if (keyCode === remoteKeys.up) {
    return "up";
  }

  return "down";
}

function focusCurrentAlbum(elements: AlbumsScreenElements, state: AlbumsScreenState): void {
  const tile = elements.grid.querySelector<HTMLElement>(
    `[data-album-index="${state.focusedIndex}"]`
  );

  if (tile) {
    focusWithoutPageScroll(tile);
    scrollIntoContainer(elements.grid, tile, 12);
  }
}

function getFocusedAlbum(
  documentRef: Document,
  elements: AlbumsScreenElements,
  state: AlbumsScreenState
): Album | null {
  const activeElement = documentRef.activeElement as HTMLElement | null;

  if (!activeElement || !elements.grid.contains(activeElement)) {
    return null;
  }

  const index = Number(activeElement.getAttribute("data-album-index"));

  if (!Number.isFinite(index)) {
    return null;
  }

  state.focusedIndex = index;
  state.preferredColumn = index % columnCount;

  return state.albums[index] || null;
}

function loadThumbnailsNearFocus(
  elements: AlbumsScreenElements,
  options: AlbumsScreenOptions,
  state: AlbumsScreenState,
  generation: number
): void {
  const window = calculateThumbnailRetentionWindow({
    columnCount,
    focusedIndex: state.focusedIndex,
    itemCount: state.albums.length,
    rowsAfter: gridThumbnailRows.after,
    rowsBefore: gridThumbnailRows.before
  });

  state.retainedThumbnailAlbumIds = readRetainedAlbumIds(state.albums, window);
  revokeThumbnailsOutsideRetention(options, state);

  for (let index = window.startIndex; index < window.endIndex; index += 1) {
    const album = state.albums[index];

    if (
      !album ||
      !album.thumbnailAssetId ||
      state.thumbnailUrls[album.id] ||
      state.thumbnailRequests[album.id]
    ) {
      continue;
    }

    state.thumbnailRequests[album.id] = generation;

    options.service
      .loadThumbnailUrl(album)
      .then((url) => {
        if (!url) {
          if (state.thumbnailRequests[album.id] === generation) {
            delete state.thumbnailRequests[album.id];
          }
          return;
        }

        if (
          !isCurrentGeneration(state, generation) ||
          elements.root.hidden ||
          state.thumbnailRequests[album.id] !== generation ||
          !state.retainedThumbnailAlbumIds[album.id]
        ) {
          if (url) {
            options.service.revokeThumbnailUrl(url);
          }

          if (state.thumbnailRequests[album.id] === generation) {
            delete state.thumbnailRequests[album.id];
          }

          return;
        }

        delete state.thumbnailRequests[album.id];

        if (state.albums[index]?.id !== album.id) {
          options.service.revokeThumbnailUrl(url);
          return;
        }

        state.thumbnailUrls[album.id] = url;
        renderThumbnail(elements, index, album, url);
      })
      .catch(() => {
        if (state.thumbnailRequests[album.id] === generation) {
          delete state.thumbnailRequests[album.id];
        }
        // A missing cover should not make the album grid unusable.
      });
  }
}

function readRetainedAlbumIds(albums: Album[], window: AssetIndexWindow): Record<string, true> {
  const retained: Record<string, true> = {};

  for (let index = window.startIndex; index < window.endIndex; index += 1) {
    const album = albums[index];

    if (album) {
      retained[album.id] = true;
    }
  }

  return retained;
}

function restoreRenderedThumbnails(
  elements: AlbumsScreenElements,
  state: AlbumsScreenState,
  window: RenderedAssetWindow
): void {
  for (let index = window.startIndex; index < window.endIndex; index += 1) {
    const album = state.albums[index];
    const url = album ? state.thumbnailUrls[album.id] : null;

    if (album && url) {
      renderThumbnail(elements, index, album, url);
    }
  }
}

function renderThumbnail(
  elements: AlbumsScreenElements,
  index: number,
  album: Album,
  url: string
): void {
  const tile = elements.grid.querySelector<HTMLElement>(`[data-album-index="${index}"]`);

  if (!tile) {
    return;
  }

  setAlbumTileCover(tile, url);
  tile.setAttribute("aria-label", albumTileLabel(album, tile.hasAttribute("data-pinned")));
}

function revokeThumbnails(options: AlbumsScreenOptions, state: AlbumsScreenState): void {
  for (const url of Object.keys(state.thumbnailUrls).map(
    (albumId) => state.thumbnailUrls[albumId]
  )) {
    if (url) {
      options.service.revokeThumbnailUrl(url);
    }
  }

  state.retainedThumbnailAlbumIds = {};
  state.thumbnailRequests = {};
  state.thumbnailUrls = {};
}

function revokeThumbnailsOutsideRetention(
  options: AlbumsScreenOptions,
  state: AlbumsScreenState
): void {
  for (const albumId of Object.keys(state.thumbnailUrls)) {
    if (state.retainedThumbnailAlbumIds[albumId]) {
      continue;
    }

    const url = state.thumbnailUrls[albumId];

    if (url) {
      options.service.revokeThumbnailUrl(url);
    }

    delete state.thumbnailUrls[albumId];
  }
}

function setStatus(elements: AlbumsScreenElements, message: string, state = "idle"): void {
  elements.status.textContent = message;
  // An empty status line is hidden so it never takes space above the grid.
  elements.status.hidden = !message;
  elements.status.setAttribute("data-state", state);
}
