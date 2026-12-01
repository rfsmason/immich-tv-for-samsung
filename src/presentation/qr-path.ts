import { Ecc, QrCode } from "../vendor/qrcodegen";

// A QR code as an SVG path in module units, with the standard 4-module quiet
// zone: one rectangle per run of dark modules in a row, the same form as the
// Support Us code (support-qr.ts).
export type QrPath = { path: string; size: number };

const quietZone = 4;

export function createQrPath(text: string): QrPath {
  const qr = QrCode.encodeText(text, Ecc.MEDIUM);
  const parts: string[] = [];

  for (let y = 0; y < qr.size; y += 1) {
    let x = 0;

    while (x < qr.size) {
      if (!qr.getModule(x, y)) {
        x += 1;
        continue;
      }

      const start = x;

      while (x < qr.size && qr.getModule(x, y)) {
        x += 1;
      }

      const width = x - start;

      parts.push(`M${start + quietZone} ${y + quietZone}h${width}v1h-${width}z`);
    }
  }

  return { path: parts.join(""), size: qr.size + quietZone * 2 };
}
