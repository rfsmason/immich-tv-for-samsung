import { describe, expect, it } from "vitest";
import { TestDocument } from "../../test/document";
import { syncViewerBackdrop } from "./viewer-backdrop";

function fixture() {
  const documentRef = new TestDocument();

  return {
    backdrop: documentRef.getElementById("backdrop") as unknown as HTMLImageElement,
    image: documentRef.getElementById("image") as unknown as HTMLImageElement
  };
}

describe("viewer backdrop", () => {
  it("shows the image's own picture", () => {
    const { backdrop, image } = fixture();

    image.src = "blob:a";
    syncViewerBackdrop(image, backdrop);

    expect(backdrop.src).toBe("blob:a");
  });

  it("lets go of the picture when the image has none", () => {
    const { backdrop, image } = fixture();

    backdrop.setAttribute("src", "blob:a");
    image.src = "";
    syncViewerBackdrop(image, backdrop);

    expect(backdrop.getAttribute("src")).toBeNull();
  });
});
