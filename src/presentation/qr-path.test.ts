import { describe, expect, it } from "vitest";
import { Ecc, QrCode } from "../vendor/qrcodegen";
import { createQrPath } from "./qr-path";

// Reads the path back into a grid of dark modules.
function readModules(path: string, size: number): boolean[][] {
  const grid = Array.from({ length: size }, () => Array.from({ length: size }, () => false));

  for (const match of path.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    const [x, y, width] = [Number(match[1]), Number(match[2]), Number(match[3])];

    for (let column = x; column < x + width; column += 1) {
      grid[y]![column] = true;
    }
  }

  return grid;
}

describe("QR code paths", () => {
  const text = "https://photos.example/tv-pair/#t=" + "x".repeat(43);

  it("draws every dark module of the code inside a four-module quiet zone", () => {
    const qr = QrCode.encodeText(text, Ecc.MEDIUM);
    const { path, size } = createQrPath(text);
    const grid = readModules(path, size);

    expect(size).toBe(qr.size + 8);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const inside = x >= 4 && y >= 4 && x < size - 4 && y < size - 4;

        expect(grid[y]![x]).toBe(inside ? qr.getModule(x - 4, y - 4) : false);
      }
    }
  });

  it("has the three finder patterns of a QR code", () => {
    const { path, size } = createQrPath(text);
    const grid = readModules(path, size);
    const finderAt = (left: number, top: number) =>
      [0, 6].every((offset) =>
        [0, 1, 2, 3, 4, 5, 6].every(
          (step) =>
            grid[top + offset]![left + step] === true && grid[top + step]![left + offset] === true
        )
      ) && grid[top + 3]![left + 3] === true;

    expect(finderAt(4, 4)).toBe(true);
    expect(finderAt(size - 11, 4)).toBe(true);
    expect(finderAt(4, size - 11)).toBe(true);
  });

  it("encodes a known version and error-correction level for the pairing link", () => {
    const qr = QrCode.encodeText(text, Ecc.MEDIUM);

    // 77 bytes at level M need version 5 (37 × 37 modules), or higher when
    // the library boosts the level within the same version.
    expect(qr.version).toBe(5);
    expect(qr.size).toBe(37);
  });
});
