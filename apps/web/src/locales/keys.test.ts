import { describe, expect, it } from "vitest";
import { en } from "./en";

const sources = import.meta.glob<string>(["../**/*.{ts,tsx}", "!../**/*.test.ts", "!./**"], { query: "?raw", import: "default", eager: true });

/** i18next falls back to printing the key itself, so a missing one only shows up on screen. Plurals live in `key_one` / `key_other`. */
function exists(key: string): boolean {
  const path = key.split(".");
  const last = path.pop()!;
  let node: unknown = en;
  for (const p of path) node = typeof node === "object" && node !== null ? (node as Record<string, unknown>)[p] : undefined;
  return typeof node === "object" && node !== null && [last, `${last}_one`, `${last}_other`].some((k) => k in node);
}

describe("locale keys", () => {
  it("every literal t() key in the app exists (zh is typed against en)", () => {
    const missing: string[] = [];
    let seen = 0;
    for (const [file, src] of Object.entries(sources)) {
      for (const [, key] of src.matchAll(/\bt\(\s*["']([a-zA-Z][\w-]*(?:\.[\w-]+)+)["']/g)) {
        seen++;
        if (!exists(key!)) missing.push(`${file}: ${key}`);
      }
    }
    expect(seen).toBeGreaterThan(500);
    expect(missing).toEqual([]);
  });
});
