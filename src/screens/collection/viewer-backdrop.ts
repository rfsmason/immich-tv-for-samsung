// The viewer's blurred background (ADR 0024): a photo that does not match the
// screen's shape, such as a standing photo, gets a blurred, dimmed and
// enlarged copy of itself behind it instead of black bars. Each viewer image
// has a backdrop <img> right after it; the stylesheet shows the backdrop only
// while its image is shown and the setting is on, and fades it with its image.
// The backdrop uses the image's own URL, so the browser decodes the photo
// once for both, and it lets go of the picture whenever its image does.
export function syncViewerBackdrop(image: HTMLImageElement, backdrop: HTMLImageElement): void {
  if (!image.src) {
    backdrop.removeAttribute("src");
    return;
  }

  if (backdrop.src !== image.src) {
    backdrop.src = image.src;
  }
}
