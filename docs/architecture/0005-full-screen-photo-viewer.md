# 0005 Full-Screen Photo Viewer

## Context

Milestone 6 adds a full-screen album asset viewer for Samsung Tizen TV. The target TV has constrained memory, and decoded media resources can be expensive, so the viewer must not reuse the thumbnail grid cache or fetch original full-resolution assets by default.

Immich exposes preview-sized media through `GET /api/assets/{id}/thumbnail?size=preview`. Current Immich source also supports `thumbnail` and `fullsize`, while `size=original` is deprecated on the thumbnail endpoint in favour of the original download endpoint.

Immich also exposes video playback through `/api/assets/{id}/video/playback`. Unlike `fetch`, an HTML `<video>` element cannot attach the normal `x-api-key` request header to its media request.

## Decision

The viewer uses Immich `preview` media for full-screen still images and video poster frames, and keeps a separate object URL retention window from the album thumbnail grid.

The viewer retains only the logical previous, current, and next album assets. It requests preview blobs only for image and video assets in that window, stores object URLs in viewer state, and revokes viewer URLs when they leave the window, when the viewer closes, when the screen hides, or when a new album loads. Preview requests are queued with at most three active viewer requests, and queued work outside the previous/current/next window is pruned before it starts.

Viewer navigation follows the loaded logical album asset order and clamps at the loaded edges.

Normal video playback is part of Milestone 6. Video assets use the Immich playback endpoint directly in the `<video>` element instead of downloading the whole video into a Blob. Live Photos use the linked `livePhotoVideoId` asset through the same playback path and play as a TV-safe single-shot animation over the still image. Audio assets remain unsupported and continue to show a clear unsupported state.

The playback URL includes the Immich API key as a query parameter because the `<video>` element cannot supply `x-api-key`. Immich supports this authentication form, and the API key is URL-encoded. This is an intentional platform trade-off: query-string credentials are more likely than headers to appear in Immich, reverse-proxy, or network access logs, so future authentication work should revisit playback authorization rather than treating query authentication as invisible.

## Consequences

Full-screen viewing has bounded memory and bounded preview-request concurrency independent of album size, and does not couple viewer preview lifecycle to the thumbnail grid lifecycle.

Album asset search requests include `withExif: true` so location metadata is available when the viewer location/EXIF display is enabled. Location display is enabled by default, and this metadata payload is considered acceptable for the current 120-asset page size. If Q950R profiling later shows search payload size is a problem, the service boundary can be revisited to request EXIF conditionally.

The viewer may require another Right press after lazy-loading more assets at the loaded edge. This keeps navigation predictable and avoids inventing a second pagination path.

Slideshow preloading in Milestone 7 can build on the same preview-window state instead of adding a separate media cache.

Video playback quality and compatibility remain areas for later hardening, including whether Samsung AVPlay is preferable to HTML5 video for some TV models.

## Update: Faces control (Milestone 15)

The viewer's bottom-right controls gain **Faces** (between Slideshow and Back) for photos and Live Photo stills. It draws Immich's face tags over the photo once it has decoded, requesting faces for the current photo only and caching the last three, so the bounded previous/current/next window is unchanged. See [ADR 0017](0017-personalisation-and-navigation.md).

## Update: the viewer split (Milestone 18, 26 October 2026)

`asset-viewer.ts` had reached 998 lines, so it was split, behaviour-neutral, before ambient mode reused it:

- **Showing and releasing one asset's still and video** (`showStill`, `clearStill`, `releaseVideo`) moved to `src/screens/media-elements.ts`. The viewer and ambient mode present every asset through it.
- **Preview loading and retention** stays in `asset-viewer-window.ts`, which ambient mode reuses as it is.
- **The slideshow** moved to `src/screens/collection/viewer-slideshow.ts`.

`asset-viewer.ts` is now 864 lines, and every existing test passed unchanged. While open, the viewer also holds the TV's screensaver off during slideshows and playback ([ADR 0006](0006-slideshow-mode.md) update, [ADR 0019](0019-ambient-mode.md)).

## Update: a focusable progress bar (Milestone 18.5, 28 October 2026)

- **The progress bar is a slider while a video shows** (not a Live Photo): Up from Play, the top button, reaches it, and Up or Down returns to Play. Left/Right on it skip 10 s, growing to 30 s and 60 s steps when held; OK plays or pauses; Back keeps its meaning. Left/Right on the picture or the buttons still move between items. See `src/screens/collection/viewer-seek.ts` and [ADR 0020](0020-viewing-and-accessibility.md).
- **The target shows at once and the seek is committed once per burst** (on release, or after 300 ms without a key). The bounded previous/current/next window is unchanged.
- **The Play toggle and suspension moved** from `asset-viewer.ts` into `viewer-playback.ts` (a pure move), so the viewer stays at 886 lines with seeking and slideshow videos added.

## Update: original videos on request

**Context.** `/video/playback` returns Immich's converted copy when there is one (720p H.264 by default), so a video started on the TV often played below its own quality.

**Decision.** A video the user starts (the Play button, or autoplay while browsing) plays its original file from `GET /assets/{id}/original` (permission `asset.download`, Immich OpenAPI spec 4.0). If that cannot be loaded or played, the viewer plays `/video/playback` instead. Slideshows, ambient mode and Live Photos keep using `/video/playback`.

**Consequences.**

- A key without `asset.download`, or a format the TV cannot play, costs one failed attempt before the stream plays.
- The spec documents byte-range requests only for `/video/playback`, so seeking in an original depends on the server and was checked on the TV.
- Authentication uses the same `apiKey` query parameter as `/video/playback`, because a `<video>` element cannot send the `x-api-key` header.
- Originals are heavy (4K phone video runs at 40–60 Mbit/s), and a web page cannot set the size of the browser's media buffer. So before an original plays, the viewer sets `preload="auto"` and waits until 8 seconds are buffered past the play position (`viewer-video-head-start.ts`). It stops waiting sooner when the video is shorter, when the buffer stops growing with at least 2 seconds ahead, when the video fails, or after 12 seconds. This absorbs short network dips; it cannot help when an original's bitrate is higher than the connection sustains.
- Measured on a Q95T (Tizen 5.5): with a 4K original, the TV fetched the file directly at 77 Mbit/s, but the browser's video player downloaded it at only 0.3 times its playing speed, so its buffer ran out. So the first time an original runs out of buffer (stalled for 250 ms, not while the user skips), it moves to `/video/playback` and continues from the same moment. A longer wait never fired on the TV: its player stalls in short bursts, playing each bit as it arrives. Samsung's AVPlay player, which downloads outside the browser, is the candidate for playing originals smoothly and would need its own ADR.
