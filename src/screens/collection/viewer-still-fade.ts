import type { AlbumAsset } from "../../domain/album";
import { clearStill, showStill } from "../media-elements";
import { syncViewerBackdrop } from "./viewer-backdrop";

// Crossfades the viewer's still from one photo to the next (ADR 0005 update).
// The outgoing picture is copied to a layer under the viewer image and stays
// there until the incoming one has decoded; then the outgoing one fades out
// as the incoming one fades in over it, and the outgoing layer is released. At most two decoded stills
// exist at once, and both belong to the bounded previous/current/next window,
// so memory stays bounded. Opening the viewer or changing from a video shows
// the still at once: there is no picture to fade from.

// Matches the transition on .asset-viewer-image[data-fade="in"] in main.css.
export const viewerStillFadeMs = 900;
// A slow decode is not waited for: the picture fades in as it arrives.
const decodeWaitMs = 700;
// Lets the browser draw the transparent starting point before fading in.
const revealDelayMs = 20;

export type ViewerStillFade = {
  // Shows `url` for `asset` in the viewer image, fading from the photo shown
  // before when there is one.
  show(asset: AlbumAsset, url: string): void;
  // Whether a photo is on screen, which the next one can fade from.
  hasPicture(): boolean;
  // Stops any fade and releases both stills.
  clear(): void;
  destroy(): void;
};

export type ViewerStillFadeTimers = {
  clear(id: number): void;
  set(callback: () => void, delayMs: number): number;
};

const windowTimers: ViewerStillFadeTimers = {
  clear: (id) => window.clearTimeout(id),
  set: (callback, delayMs) => window.setTimeout(callback, delayMs)
};

export type ViewerStillFadeOptions = {
  // The blurred background behind each image (viewer-backdrop.ts), kept to
  // the same picture as its image.
  backdrops?: { image: HTMLImageElement; outgoing: HTMLImageElement };
  timers?: ViewerStillFadeTimers;
};

export function createViewerStillFade(
  image: HTMLImageElement,
  outgoing: HTMLImageElement,
  options: ViewerStillFadeOptions = {}
): ViewerStillFade {
  const timers = options.timers ?? windowTimers;
  const backdrops = options.backdrops;
  let timerIds: number[] = [];
  let stopWaiting: (() => void) | null = null;
  // Bumped on every cancel, so a decode that settles late is ignored.
  let fadeId = 0;

  function later(callback: () => void, delayMs: number): void {
    const id = timers.set(() => {
      timerIds = timerIds.filter((timerId) => timerId !== id);
      callback();
    }, delayMs);

    timerIds.push(id);
  }

  function cancel(): void {
    fadeId += 1;
    timerIds.forEach((id) => timers.clear(id));
    timerIds = [];
    stopWaiting?.();
    stopWaiting = null;
  }

  function syncBackdrops(): void {
    if (backdrops) {
      syncViewerBackdrop(image, backdrops.image);
      syncViewerBackdrop(outgoing, backdrops.outgoing);
    }
  }

  function finish(): void {
    clearStill(outgoing);
    syncBackdrops();
    outgoing.removeAttribute("data-fade");
    image.removeAttribute("data-fade");
  }

  function reveal(): void {
    // Stops the decode wait and its fallback timer, so the fade starts once.
    cancel();
    // A transition runs only from a style the browser has worked out. The
    // outgoing layer was hidden (display: none) until just now and the
    // incoming photo was only just made transparent, so reading their layout
    // settles those starting styles first; without it the TV can skip
    // straight to the end and cut instead of fading.
    void outgoing.offsetWidth;
    void image.offsetWidth;
    // The photo just left fades out a little faster than the next fades in,
    // so the change dips gently instead of cutting across.
    outgoing.setAttribute("data-fade", "out");
    image.setAttribute("data-fade", "in");
    later(finish, viewerStillFadeMs + 60);
  }

  // Reveals once the picture is decoded, not merely loaded: a load event can
  // come before the pixels are ready, and decoding mid-fade makes the fade
  // stutter on a TV. HTMLImageElement.decode() arrived in Chromium 64, so
  // Tizen 5.0 (Chromium 63) falls back to the load event alone.
  function revealWhenDecoded(fade: number): void {
    const decodable = image as HTMLImageElement & { decode?: () => Promise<void> };

    if (typeof decodable.decode !== "function") {
      later(reveal, revealDelayMs);
      return;
    }

    const revealIfCurrent = () => {
      if (fade === fadeId) {
        reveal();
      }
    };

    decodable.decode().then(revealIfCurrent, revealIfCurrent);
  }

  function waitForDecode(): void {
    const fade = fadeId;

    later(reveal, decodeWaitMs);

    if (image.complete && image.naturalWidth > 0) {
      revealWhenDecoded(fade);
      return;
    }

    const onLoad = () => {
      stopWaiting?.();
      stopWaiting = null;
      revealWhenDecoded(fade);
    };
    const onError = () => reveal();

    image.addEventListener("load", onLoad);
    image.addEventListener("error", onError);
    stopWaiting = () => {
      image.removeEventListener("load", onLoad);
      image.removeEventListener("error", onError);
    };
  }

  return {
    show(asset, url) {
      cancel();

      const previousUrl = image.src || null;
      const canFade =
        !image.hidden &&
        previousUrl !== null &&
        previousUrl !== url &&
        image.getAttribute("data-asset-id") !== asset.id;

      if (!canFade) {
        finish();
        showStill(image, asset, url);
        syncBackdrops();
        return;
      }

      outgoing.removeAttribute("data-fade");
      outgoing.src = previousUrl;
      outgoing.hidden = false;
      image.setAttribute("data-fade", "hidden");
      showStill(image, asset, url);
      syncBackdrops();
      waitForDecode();
    },
    hasPicture() {
      return !image.hidden && Boolean(image.src);
    },
    clear() {
      cancel();
      finish();
      clearStill(image);
      syncBackdrops();
    },
    destroy() {
      cancel();
      finish();
    }
  };
}
