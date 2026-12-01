// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { fitVideoBox, keepVideoProportions } from "./video-fit";

const tv = { height: 1080, width: 1920 };

describe("video box", () => {
  it("fills a 16:9 screen with a 16:9 video", () => {
    expect(fitVideoBox({ height: 2160, width: 3840 }, tv)).toEqual({
      height: 1080,
      left: 0,
      top: 0,
      width: 1920
    });
  });

  it("keeps a portrait phone video upright and whole, with bars at the sides", () => {
    expect(fitVideoBox({ height: 1920, width: 1080 }, tv)).toEqual({
      height: 1080,
      left: 656,
      top: 0,
      width: 608
    });
  });

  it("keeps a wider-than-screen video whole, with bars above and below", () => {
    expect(fitVideoBox({ height: 800, width: 1920 }, tv)).toEqual({
      height: 800,
      left: 0,
      top: 140,
      width: 1920
    });
  });

  it("keeps a square video square", () => {
    const box = fitVideoBox({ height: 720, width: 720 }, tv)!;

    expect(box.width).toBe(box.height);
    expect(box).toEqual({ height: 1080, left: 420, top: 0, width: 1080 });
  });

  it("enlarges a small video to the screen, in proportion", () => {
    expect(fitVideoBox({ height: 480, width: 640 }, tv)).toEqual({
      height: 1080,
      left: 240,
      top: 0,
      width: 1440
    });
  });

  it("never exceeds the stage, and stays within a pixel of the exact size", () => {
    for (const [width, height] of [
      [1081, 1919],
      [1919, 1081],
      [333, 777],
      [3840, 1600],
      [1440, 1080]
    ]) {
      const box = fitVideoBox({ height: height!, width: width! }, tv)!;
      const scale = Math.min(tv.width / width!, tv.height / height!);

      expect(box.left + box.width).toBeLessThanOrEqual(tv.width);
      expect(box.top + box.height).toBeLessThanOrEqual(tv.height);
      expect(Math.abs(box.width - width! * scale)).toBeLessThanOrEqual(1);
      expect(Math.abs(box.height - height! * scale)).toBeLessThanOrEqual(1);
    }
  });

  it("has no box while a size is unknown", () => {
    expect(fitVideoBox({ height: 0, width: 0 }, tv)).toBeNull();
    expect(fitVideoBox({ height: 1080, width: 1920 }, { height: 0, width: 0 })).toBeNull();
    expect(fitVideoBox({ height: Number.NaN, width: 1920 }, tv)).toBeNull();
  });
});

function videoWithSize(width: number, height: number): HTMLVideoElement {
  const video = document.createElement("video");

  Object.defineProperty(video, "videoWidth", { configurable: true, value: width });
  Object.defineProperty(video, "videoHeight", { configurable: true, value: height });
  return video;
}

describe("keeping a video's proportions", () => {
  it("sizes the element to the video once its size is known", () => {
    const video = videoWithSize(1080, 1920);
    keepVideoProportions(video, { stage: () => tv });

    video.dispatchEvent(new Event("loadedmetadata"));

    expect(video.style.width).toBe("608px");
    expect(video.style.height).toBe("1080px");
    expect(video.style.left).toBe("656px");
    expect(video.style.top).toBe("0px");
    expect(video.style.right).toBe("auto");
    expect(video.style.bottom).toBe("auto");
  });

  it("follows a change of size mid-stream", () => {
    let size = { height: 1080, width: 1920 };
    const video = document.createElement("video");
    Object.defineProperty(video, "videoWidth", { get: () => size.width });
    Object.defineProperty(video, "videoHeight", { get: () => size.height });
    keepVideoProportions(video, { stage: () => tv });

    video.dispatchEvent(new Event("loadedmetadata"));
    expect(video.style.width).toBe("1920px");

    size = { height: 1920, width: 1080 };
    video.dispatchEvent(new Event("resize"));
    expect(video.style.width).toBe("608px");
  });

  it("goes back to the full stage when its source is released", () => {
    const video = videoWithSize(1080, 1920);
    keepVideoProportions(video, { stage: () => tv });

    video.dispatchEvent(new Event("loadedmetadata"));
    video.dispatchEvent(new Event("emptied"));

    expect(video.getAttribute("style") ?? "").toBe("");
  });

  it("leaves other inline styles, such as opacity, alone", () => {
    const video = videoWithSize(1080, 1920);
    video.style.opacity = "0";
    keepVideoProportions(video, { stage: () => tv });

    video.dispatchEvent(new Event("loadedmetadata"));
    video.dispatchEvent(new Event("emptied"));

    expect(video.style.opacity).toBe("0");
  });

  it("measures the parent when no stage is given", () => {
    const stage = document.createElement("div");
    const video = videoWithSize(1920, 1080);
    Object.defineProperty(stage, "clientWidth", { value: 1280 });
    Object.defineProperty(stage, "clientHeight", { value: 720 });
    stage.appendChild(video);
    keepVideoProportions(video);

    video.dispatchEvent(new Event("loadedmetadata"));

    expect(video.style.width).toBe("1280px");
    expect(video.style.height).toBe("720px");
  });

  it("stops and restores the stylesheet's box when stopped", () => {
    const video = videoWithSize(1080, 1920);
    const stop = keepVideoProportions(video, { stage: () => tv });

    video.dispatchEvent(new Event("loadedmetadata"));
    stop();
    expect(video.style.width).toBe("");

    video.dispatchEvent(new Event("loadedmetadata"));
    expect(video.style.width).toBe("");
  });
});

describe("keeping proportions without a full window", () => {
  it("still fits the video when the window cannot be listened to", () => {
    const video = videoWithSize(1080, 1920);
    const stop = keepVideoProportions(video, { stage: () => tv, windowRef: { innerWidth: 1 } });

    video.dispatchEvent(new Event("loadedmetadata"));
    expect(video.style.width).toBe("608px");
    expect(stop).not.toThrow();
  });

  it("refits when the window resizes", () => {
    let stageSize = tv;
    const video = videoWithSize(1920, 1080);
    keepVideoProportions(video, { stage: () => stageSize });

    video.dispatchEvent(new Event("loadedmetadata"));
    stageSize = { height: 720, width: 1280 };
    window.dispatchEvent(new Event("resize"));

    expect(video.style.width).toBe("1280px");
  });
});
