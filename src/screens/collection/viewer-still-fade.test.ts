import { describe, expect, it } from "vitest";
import type { AlbumAsset } from "../../domain/album";
import { TestDocument } from "../../test/document";
import { createViewerStillFade, type ViewerStillFadeTimers } from "./viewer-still-fade";

function asset(id: string): AlbumAsset {
  return { id, name: `${id}.jpg`, type: "image" } as AlbumAsset;
}

function fakeTimers() {
  let nextId = 1;
  const pending = new Map<number, { callback: () => void; delayMs: number }>();
  const timers: ViewerStillFadeTimers = {
    clear: (id) => pending.delete(id),
    set(callback, delayMs) {
      const id = nextId++;
      pending.set(id, { callback, delayMs });
      return id;
    }
  };

  return {
    pending,
    // Runs the timer due first.
    runNext() {
      const next = [...pending.entries()].sort((a, b) => a[1].delayMs - b[1].delayMs)[0];
      if (next) {
        pending.delete(next[0]);
        next[1].callback();
      }
    },
    runAll() {
      while (pending.size > 0) {
        const next = [...pending.entries()].sort((a, b) => a[1].delayMs - b[1].delayMs)[0];
        if (!next) {
          return;
        }
        const [id, timer] = next;
        pending.delete(id);
        timer.callback();
      }
    },
    timers
  };
}

function fixture() {
  const documentRef = new TestDocument();
  const image = documentRef.getElementById("image") as unknown as HTMLImageElement;
  const outgoing = documentRef.getElementById("outgoing") as unknown as HTMLImageElement;
  const clock = fakeTimers();

  image.hidden = true;
  outgoing.hidden = true;

  return {
    clock,
    fade: createViewerStillFade(image, outgoing, { timers: clock.timers }),
    image,
    outgoing
  };
}

describe("viewer still fade", () => {
  it("shows the first photo at once, with nothing to fade from", () => {
    const { clock, fade, image, outgoing } = fixture();

    fade.show(asset("a"), "blob:a");

    expect(image.src).toBe("blob:a");
    expect(image.hidden).toBe(false);
    expect(image.getAttribute("data-fade")).toBeNull();
    expect(outgoing.hidden).toBe(true);
    expect(clock.pending.size).toBe(0);
  });

  it("keeps the previous photo underneath until the next one has loaded", () => {
    const { clock, fade, image, outgoing } = fixture();

    fade.show(asset("a"), "blob:a");
    fade.show(asset("b"), "blob:b");

    expect(outgoing.src).toBe("blob:a");
    expect(outgoing.hidden).toBe(false);
    expect(image.src).toBe("blob:b");
    expect(image.getAttribute("data-fade")).toBe("hidden");

    image.dispatchEvent(new Event("load"));
    expect(image.getAttribute("data-fade")).toBe("hidden");

    clock.runNext();
    expect(image.getAttribute("data-fade")).toBe("in");
    expect(outgoing.getAttribute("data-fade")).toBe("out");

    clock.runAll();
    expect(outgoing.getAttribute("data-fade")).toBeNull();
    expect(image.getAttribute("data-fade")).toBeNull();
    expect(outgoing.hidden).toBe(true);
  });

  it("fades in anyway when the next photo is slow to decode", () => {
    const { clock, fade, image, outgoing } = fixture();

    fade.show(asset("a"), "blob:a");
    fade.show(asset("b"), "blob:b");
    clock.runAll();

    expect(image.getAttribute("data-fade")).toBeNull();
    expect(outgoing.hidden).toBe(true);
  });

  it("releases both stills when cleared mid-fade", () => {
    const { clock, fade, image, outgoing } = fixture();

    fade.show(asset("a"), "blob:a");
    fade.show(asset("b"), "blob:b");
    fade.clear();

    expect(image.hidden).toBe(true);
    expect(outgoing.hidden).toBe(true);
    expect(clock.pending.size).toBe(0);
  });

  it("does not fade when the same photo is shown again", () => {
    const { fade, image, outgoing } = fixture();

    fade.show(asset("a"), "blob:a");
    fade.show(asset("a"), "blob:a");

    expect(image.getAttribute("data-fade")).toBeNull();
    expect(outgoing.hidden).toBe(true);
  });
});

describe("viewer still fade picture", () => {
  it("reports whether a photo is on screen to fade from", () => {
    const { fade } = fixture();

    expect(fade.hasPicture()).toBe(false);
    fade.show(asset("a"), "blob:a");
    expect(fade.hasPicture()).toBe(true);
    fade.clear();
    expect(fade.hasPicture()).toBe(false);
  });
});

describe("viewer still fade timers", () => {
  it("starts the fade once, leaving only the clean-up pending", () => {
    const { clock, fade, image } = fixture();

    fade.show(asset("a"), "blob:a");
    fade.show(asset("b"), "blob:b");
    image.dispatchEvent(new Event("load"));
    clock.runNext();

    expect(image.getAttribute("data-fade")).toBe("in");
    expect(clock.pending.size).toBe(1);
  });

  it("waits for the picture to decode where the browser can say", async () => {
    const { clock, fade, image } = fixture();
    let decoded: () => void = () => undefined;

    Object.assign(image, {
      decode: () =>
        new Promise<void>((resolve) => {
          decoded = resolve;
        })
    });
    fade.show(asset("a"), "blob:a");
    fade.show(asset("b"), "blob:b");
    image.dispatchEvent(new Event("load"));
    expect(image.getAttribute("data-fade")).toBe("hidden");

    decoded();
    await Promise.resolve();
    expect(image.getAttribute("data-fade")).toBe("in");
    expect(clock.pending.size).toBe(1);
  });

  it("ignores a decode that settles after the viewer moved on", async () => {
    const { fade, image } = fixture();
    let decoded: () => void = () => undefined;

    Object.assign(image, {
      decode: () =>
        new Promise<void>((resolve) => {
          decoded = resolve;
        })
    });
    fade.show(asset("a"), "blob:a");
    fade.show(asset("b"), "blob:b");
    image.dispatchEvent(new Event("load"));
    fade.clear();

    decoded();
    await Promise.resolve();
    expect(image.getAttribute("data-fade")).toBeNull();
  });
});
