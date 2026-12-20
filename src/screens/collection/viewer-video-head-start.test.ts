import { describe, expect, it } from "vitest";
import {
  readBufferedAheadSeconds,
  videoHeadStartSeconds,
  waitForVideoHeadStart,
  type VideoHeadStartTimers
} from "./viewer-video-head-start";

function fakeVideo(ranges: Array<[number, number]>, currentTime = 0, duration = 60) {
  return {
    buffered: {
      length: ranges.length,
      start: (index: number) => ranges[index]![0],
      end: (index: number) => ranges[index]![1]
    } as TimeRanges,
    currentTime,
    duration,
    error: null as MediaError | null,
    ranges
  };
}

// Runs the poll by hand: each step moves the clock to the next poll.
function fakeClock() {
  let time = 0;
  let next: (() => void) | null = null;
  const timers: VideoHeadStartTimers = {
    now: () => time,
    set(callback, delayMs) {
      next = () => {
        time += delayMs;
        callback();
      };
      return 1;
    }
  };

  return {
    step() {
      const run = next;
      next = null;
      run?.();
    },
    get waiting() {
      return next !== null;
    },
    timers
  };
}

async function settled(promise: Promise<void>): Promise<boolean> {
  let done = false;
  void promise.then(() => {
    done = true;
  });
  await Promise.resolve();
  await Promise.resolve();
  return done;
}

describe("video head start", () => {
  it("counts only what is buffered on from the play position", () => {
    expect(readBufferedAheadSeconds(fakeVideo([[0, 5]], 2))).toBe(3);
    expect(readBufferedAheadSeconds(fakeVideo([[10, 20]], 2))).toBe(0);
    expect(readBufferedAheadSeconds(fakeVideo([], 0))).toBe(0);
  });

  it("waits until the head start is buffered", async () => {
    const video = fakeVideo([[0, 1]]);
    const clock = fakeClock();
    const wait = waitForVideoHeadStart(video, () => true, clock.timers);

    expect(await settled(wait)).toBe(false);
    video.buffered = fakeVideo([[0, videoHeadStartSeconds]]).buffered;
    clock.step();
    expect(await settled(wait)).toBe(true);
  });

  it("needs only the rest of a short video", async () => {
    const clock = fakeClock();
    const wait = waitForVideoHeadStart(fakeVideo([[0, 3]], 0, 3), () => true, clock.timers);

    expect(await settled(wait)).toBe(true);
  });

  it("starts once the buffer stops growing with a little ahead", async () => {
    const clock = fakeClock();
    const wait = waitForVideoHeadStart(fakeVideo([[0, 3]]), () => true, clock.timers);

    for (let step = 0; step < 7; step += 1) clock.step();
    expect(await settled(wait)).toBe(false);
    clock.step();
    expect(await settled(wait)).toBe(true);
  });

  it("stops waiting when the viewer moves on or the video fails", async () => {
    let current = true;
    const clock = fakeClock();
    const video = fakeVideo([]);
    const moved = waitForVideoHeadStart(video, () => current, clock.timers);

    current = false;
    clock.step();
    expect(await settled(moved)).toBe(true);
    expect(clock.waiting).toBe(false);

    const failing = fakeVideo([]);
    failing.error = { code: 4 } as MediaError;
    expect(await settled(waitForVideoHeadStart(failing, () => true, fakeClock().timers))).toBe(
      true
    );
  });

  it("gives up after twelve seconds", async () => {
    const clock = fakeClock();
    const wait = waitForVideoHeadStart(fakeVideo([[0, 1]]), () => true, clock.timers);

    for (let step = 0; step < 47; step += 1) clock.step();
    expect(await settled(wait)).toBe(false);
    clock.step();
    expect(await settled(wait)).toBe(true);
  });
});
