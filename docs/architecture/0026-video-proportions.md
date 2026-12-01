# 0026 - Video Proportions on the TV

## Context

Videos looked stretched on a Samsung UN65BU8000 (Tizen 6.5), while photos showed correctly. Both use `object-fit: contain` in a full-screen box. Samsung TVs draw `<video>` on a hardware video plane that fills the element's box and ignores `object-fit`, so a video whose proportions differ from the box (a portrait phone video, 4:3, cinemascope) is stretched to fill it. The same symptom is reported for other Tizen players ([Plex](https://forums.plex.tv/t/aspect-ratio-issue-with-vertical-videos-on-samsung-tizen-plex-app/845524), [Emby](https://emby.media/community/topic/89462-bug-wrong-aspect-ratio-on-home-videos)).

A video must keep its proportions, and nothing may be cropped, in height or width.

## Decision

- **The box takes the video's shape.** `keepVideoProportions` (`src/screens/video-fit.ts`) sizes the `<video>` element itself to the largest rectangle with the video's proportions that fits its stage, centred, in whole pixels and never larger than the stage. The stage's black shows around it, as around a photo.
- **When.** On `loadedmetadata` and `resize` (the video's size became known or changed) and on window `resize`. On `emptied` (source released) the inline size is removed and the stylesheet's full-stage box returns.
- **Where.** The viewer's video (videos and Live Photo motion) and ambient mode's video. The stylesheet's `object-fit: contain` stays, so a browser that honours it behaves the same either way.
- **Proportions come from `videoWidth` and `videoHeight`.** In Chromium they already account for a rotation flag, so a phone video recorded landscape with a 90° flag is shown upright and whole.

## Consequences

- Videos are letterboxed or pillarboxed like photos, never stretched or cropped.
- Unverified on the TV when written: whether Tizen 6.5 reports `videoWidth`/`videoHeight` after the rotation flag, as Chromium does. If it reports the stored size, a rotated phone video would get a landscape box.
- Only the element's position and size are set inline; other inline styles (the Live Photo opacity) are untouched.
