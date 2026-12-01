import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { tvApiKeyPermissions } from "./permissions.ts";

describe("TV API key permissions", () => {
  it("match the README's list of permissions the app needs", () => {
    const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
    const section = readme.split("### Required API key permissions")[1]?.split("\n## ")[0] ?? "";
    const listed = [...section.matchAll(/^\| `([a-z.]+)` \|/gm)].map((match) => match[1]);

    expect(listed.length).toBeGreaterThan(0);
    expect([...tvApiKeyPermissions].sort()).toEqual(listed.sort());
  });
});
