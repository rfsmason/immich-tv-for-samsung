import { randomBytes, randomInt } from "node:crypto";

// Letters and digits that can't be mistaken for one another on a TV.
const codeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// A secret for a URL or request body: 32 random bytes, base64url.
export function createSecret(): string {
  return randomBytes(32).toString("base64url");
}

// The short code a person reads off the TV, such as "K7QM-4XDP" (40 bits).
export function createPairingCode(): string {
  let code = "";

  for (let index = 0; index < 8; index += 1) {
    code += codeAlphabet[randomInt(codeAlphabet.length)];
  }

  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

// What a person typed, as a code: upper case, without spaces or dashes,
// with the dash put back. Returns null when it can't be a code.
export function normalizePairingCode(value: string): string | null {
  const compact = value.toUpperCase().replace(/[\s-]/g, "");

  if (compact.length !== 8 || [...compact].some((char) => !codeAlphabet.includes(char))) {
    return null;
  }

  return `${compact.slice(0, 4)}-${compact.slice(4)}`;
}
