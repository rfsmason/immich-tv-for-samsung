// A head start for original videos (ADR 0005 update): before a video the
// user started plays its original file, the viewer lets the browser download
// a few seconds ahead, so short network dips are absorbed by what is already
// buffered instead of stalling playback at once. The browser's own buffer
// size cannot be set from a web page; this only decides when play begins.
//
// It waits until `headStartSeconds` are buffered past the play position (or
// the rest of a shorter video), and gives up waiting when the buffer stops
// growing (the browser has reached its own limit), when the video fails, when
// the viewer has moved on, or after `maxWaitMs`.

export const videoHeadStartSeconds = 8;
const maxWaitMs = 12000;
// The buffer has stopped growing once it is unchanged for this long.
const stalledMs = 2000;
// A stalled buffer still starts playback only with this much ahead.
const minimumAheadSeconds = 2;
const pollMs = 250;

export type VideoHeadStartTimers = {
  now(): number;
  set(callback: () => void, delayMs: number): number;
};

const defaultTimers: VideoHeadStartTimers = {
  now: () => Date.now(),
  set: (callback, delayMs) => setTimeout(callback, delayMs) as unknown as number
};

type BufferedVideo = Pick<HTMLVideoElement, "buffered" | "currentTime" | "duration" | "error">;

// Seconds buffered from the play position on, without gaps.
export function readBufferedAheadSeconds(video: BufferedVideo): number {
  const position = video.currentTime;

  for (let index = 0; index < video.buffered.length; index += 1) {
    const start = video.buffered.start(index);
    const end = video.buffered.end(index);

    if (start <= position + 0.1 && end >= position) {
      return end - position;
    }
  }

  return 0;
}

// Resolves when the video has its head start or waiting should stop. It
// polls instead of listening, so it leaves nothing behind: once `isCurrent`
// turns false it stops at the next tick.
export function waitForVideoHeadStart(
  video: BufferedVideo,
  isCurrent: () => boolean,
  timers: VideoHeadStartTimers = defaultTimers
): Promise<void> {
  const startedAt = timers.now();
  let lastAhead = -1;
  let lastGrowthAt = startedAt;

  return new Promise((resolve) => {
    const check = () => {
      const now = timers.now();
      const ahead = readBufferedAheadSeconds(video);
      const remaining = Number.isFinite(video.duration)
        ? Math.max(0, video.duration - video.currentTime - 0.25)
        : Infinity;

      if (ahead > lastAhead) {
        lastAhead = ahead;
        lastGrowthAt = now;
      }

      if (
        !isCurrent() ||
        Boolean(video.error) ||
        ahead >= Math.min(videoHeadStartSeconds, remaining) ||
        (now - lastGrowthAt >= stalledMs && ahead >= minimumAheadSeconds) ||
        now - startedAt >= maxWaitMs
      ) {
        resolve();
        return;
      }

      timers.set(check, pollMs);
    };

    check();
  });
}
