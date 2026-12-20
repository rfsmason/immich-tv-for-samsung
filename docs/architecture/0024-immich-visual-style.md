# ADR 0024: Immich visual style, crossfading viewer and UI resolution

## Context

The app looked dated next to Immich itself: a bright landscape picture behind every screen under a blue wash, all text in light brand blue, Arial in heavy weights and capitals, and outlined boxes for every menu item. Its viewer also switched photos abruptly, and the question came up whether originals or a 4K canvas would show photos more sharply on a UHD TV.

## Decision

- **Immich's dark theme.** The colour tokens (ADR 0020) now follow Immich web's dark theme: background `#0a0a0a`, text `#e5e7eb` with neutral greys for supporting text, and Immich's dark primary `#accbfa` only for the current item and focus. The background picture (`assets/app-background.jpg`) is removed; ADR 0017's standard background is now a plain colour. High contrast is unchanged and still overrides the tokens only.
- **Google Sans.** Immich web's own typeface, bundled as three small static WOFF2 files (400, 500, 700; Latin only, about 17 KB each) under the SIL Open Font License, which ships with the app (`assets/fonts/OFL.txt`; provenance in `assets/CREDITS.md`). Weights are lighter and labels are no longer set in capitals.
- **Shapes and focus.** Menu and Settings section buttons are borderless pills (a soft blue pill marks the current item), ordinary buttons are pills and fields, tiles and panels use 16 px corners. Focus is the primary-colour fill with a white ring separated by a gap of the background, so it stays obvious from across the room. High contrast restores a visible edge on every control.
- **Crossfading viewer.** The viewer fades from one still to the next (`src/screens/collection/viewer-still-fade.ts`): the outgoing picture stays on a layer under the viewer image until the next has decoded (at most 700 ms), then the outgoing picture fades out over 600 ms while the next fades in over 900 ms, a gentle dip rather than a cut. The pictures are decoded before the fade (`HTMLImageElement.decode()` where the browser has it, Chromium 64 and later) and composited on their own layers, so the TV's GPU runs it; while the next photo is still loading, the one just left stays on screen rather than a spinner. Only two decoded stills exist at once, both inside the previous/current/next window (ADR 0005). Opening the viewer, or changing from a video, shows the still at once.
- **Previews stay the viewer's source.** Originals and a 4K canvas were measured, not assumed. Samsung documents a 1920×1080 web-app canvas on UHD TVs, scaled to the panel, with only video on a separate 4K path. On a 2020 Q95T (Tizen 5.5) a test page reported a 1920×1080 window and screen at device pixel ratio 1, and 1-pixel lines of a 3840×2160 canvas blurred to grey, both with the standard canvas and with `<meta name="viewport" content="width=3840">`. Immich sizes previews so the shorter side is 1440 px by default (`fit: 'outside'`), already more than the canvas shows. Originals would cost memory and the `asset.download` permission for no visible gain.

## Consequences

- The runtime file lists (build, static check, packaging) swap the background picture for the four font files.
- Every new colour remains a token, so `scripts/check-contrast.mjs` keeps measuring the theme.
- If a future Samsung TV renders web content above 1920×1080, the preview-versus-original decision should be measured again on that TV.

## Update: blurred background behind standing photos

**Context.** A standing photo on a landscape TV leaves two wide black bars. Rotating it fills the screen but shows it sideways, and zooming to fill crops heads and feet.

**Decision.** The viewer puts a blurred, dimmed, enlarged copy of the photo behind it (`viewer-backdrop.ts`), as the album tiles already do. It is on by default and can be turned off under Settings › Display › Blurred background.

**Reasoning and consequences.**

- Each viewer image has a backdrop `<img>` right after it that uses the same URL, so the photo is decoded once for both. The backdrop drops its picture whenever its image does, so memory stays within the previous/current/next window.
- The stylesheet shows a backdrop only while its image is shown, and fades it with the image's `data-fade`. A crossfade therefore carries the background along.
- The backdrop is laid out at a quarter of the screen, blurred there, then scaled up four times. The TV blurs a small picture rather than a full-screen one, which keeps the crossfade light on the GPU.
- Any photo that does not match 16:9 gets the background in its empty bars, not only standing photos.
