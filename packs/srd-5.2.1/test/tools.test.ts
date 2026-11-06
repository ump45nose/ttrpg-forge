import { Engine, localize } from "@forge/core";
import { describe, expect, it } from "vitest";
import { srd52 } from "../src";
import { ARTISAN, INSTRUMENTS } from "../src/classes/common";
import { quickBuild } from "./autofill";

const engine = new Engine([srd52]);

describe("artisan's tools and musical instruments", () => {
  it("every tool the class choices list is a priced SRD item", () => {
    for (const id of [...ARTISAN, ...INSTRUMENTS]) {
      const e = engine.reg.getOf("item", `item:${id}`);
      expect(e?.itemType, id).toBe("tool");
      expect(e?.cost, id).toBeTruthy();
    }
  });

  it("bard and monk tool choices offer named items", () => {
    for (const [cls, id] of [["class:bard", "instruments"], ["class:monk", "tool"]] as const) {
      const s = engine.evaluate(quickBuild(engine, cls, undefined, 1)).sheet;
      const ch = s.choices.find((c) => c.path.startsWith(cls) && c.path.endsWith(`/${id}`))!;
      const opts = engine.options(s, ch.path);
      expect(opts.length, ch.path).toBe(id === "tool" ? ARTISAN.length + INSTRUMENTS.length : INSTRUMENTS.length);
      for (const o of opts) expect(localize(o.name, "zh"), o.id).not.toBe(o.id);
    }
  });
});
