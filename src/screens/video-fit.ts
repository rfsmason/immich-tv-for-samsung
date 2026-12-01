// Keeps a video's own proportions on the TV (ADR 0026). The stylesheet asks
// for `object-fit: contain`, as for photos, but Samsung TVs draw video on a
// hardware plane that fills the <video> element's box and ignores
// object-fit, so a video whose shape differs from the box is stretched.
// Here the box itself takes the video's shape: the largest rectangle with
// the video's proportions that fits inside the stage, centred, with the
// stage's black around it. Nothing is cropped, in height or width.

type FitOptions = {
  // The area the video may fill; the element's parent unless given.
  stage?: () => { height: number; width: number };
  // The window to follow for resizes; the element's own unless given.
  windowRef?: Partial<
    Pick<Window, "addEventListener" | "innerHeight" | "innerWidth" | "removeEventListener">
  > | null;
};

export type VideoBox = { height: number; left: number; top: number; width: number };

// The largest box with the video's proportions inside the stage, centred,
// or null when either size is unknown. Whole pixels; never larger than the
// stage.
export function fitVideoBox(
  video: { height: number; width: number },
  stage: { height: number; width: number }
): VideoBox | null {
  if (!(video.width > 0 && video.height > 0 && stage.width > 0 && stage.height > 0)) {
    return null;
  }

  const scale = Math.min(stage.width / video.width, stage.height / video.height);
  const width = Math.min(stage.width, Math.round(video.width * scale));
  const height = Math.min(stage.height, Math.round(video.height * scale));

  return {
    height,
    left: Math.floor((stage.width - width) / 2),
    top: Math.floor((stage.height - height) / 2),
    width
  };
}

const boxProperties = ["width", "height", "left", "top", "right", "bottom"] as const;

// Sizes `video` to its own proportions whenever its size becomes known or
// changes, and when the window resizes; a video without a source goes back
// to the stylesheet's full-stage box. Returns a function that stops it.
export function keepVideoProportions(
  video: HTMLVideoElement,
  options: FitOptions = {}
): () => void {
  // Test documents may have no window, or a partial one.
  const windowRef =
    options.windowRef !== undefined ? options.windowRef : video.ownerDocument?.defaultView || null;
  const listensToWindow =
    typeof windowRef?.addEventListener === "function" &&
    typeof windowRef.removeEventListener === "function";
  const stage =
    options.stage ||
    (() => {
      const parent = video.parentElement;
      const width = parent?.clientWidth || windowRef?.innerWidth || 0;
      const height = parent?.clientHeight || windowRef?.innerHeight || 0;

      return { height, width };
    });

  function reset(): void {
    boxProperties.forEach((property) => video.style.removeProperty(property));
  }

  function fit(): void {
    const box = fitVideoBox({ height: video.videoHeight, width: video.videoWidth }, stage());

    if (!box) {
      reset();
      return;
    }

    video.style.width = `${box.width}px`;
    video.style.height = `${box.height}px`;
    video.style.left = `${box.left}px`;
    video.style.top = `${box.top}px`;
    video.style.right = "auto";
    video.style.bottom = "auto";
  }

  video.addEventListener("loadedmetadata", fit);
  video.addEventListener("resize", fit);
  video.addEventListener("emptied", reset);
  if (listensToWindow) {
    windowRef!.addEventListener!("resize", fit);
  }

  return () => {
    video.removeEventListener("loadedmetadata", fit);
    video.removeEventListener("resize", fit);
    video.removeEventListener("emptied", reset);
    if (listensToWindow) {
      windowRef!.removeEventListener!("resize", fit);
    }
    reset();
  };
}
