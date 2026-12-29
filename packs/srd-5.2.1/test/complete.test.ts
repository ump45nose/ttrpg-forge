import { ABILITIES, applyOps, arrangeAbilities, completeBuild, emptyBuild, Engine, pickClassOps } from "@forge/core";
import { describe, expect, it } from "vitest";
import { srd52 } from "../src";

const engine = new Engine([srd52]);
const classes = engine.reg.all("class");

describe("finish it for me", () => {
  it.each(classes.map((c) => c.id))("%s: leaves nothing open and breaks no rule", (id) => {
    for (const level of [1, 5, 8]) {
      const b = completeBuild(engine, applyOps(emptyBuild(level), [{ op: "setClass", id }, { op: "setLevel", level }]));
      const { sheet, issues } = engine.evaluate(b);
      expect(sheet.pendingCount).toBe(0);
      expect(issues.filter((i) => i.severity === "error")).toEqual([]);
      for (const a of ABILITIES) expect(sheet.abilities[a].score).toBeLessThanOrEqual(20);
      const learned = Object.entries(b.choices).filter(([p]) => p.includes("spell")).flatMap(([, v]) => v);
      expect(new Set(learned).size).toBe(learned.length);
      for (const sc of sheet.spellcasting) if (sc.mode !== "known") expect(b.prepared[sc.classId]).toHaveLength(sc.preparedMax);
    }
  });

  it("keeps what the player picked, and has nothing to do without a class", () => {
    const start = applyOps(emptyBuild(1), [{ op: "setClass", id: "class:wizard" }, { op: "setSpecies", id: "species:elf" }]);
    const cantrips = engine.evaluate(start).sheet.choices.find((c) => c.path.startsWith("class:wizard") && c.path.endsWith("cantrips"))!;
    const b = applyOps(start, [{ op: "setChoice", path: cantrips.path, selected: ["spell:light"] }]);
    const done = completeBuild(engine, b);
    expect(done.speciesId).toBe("species:elf");
    expect(done.choices[cantrips.path]![0]).toBe("spell:light");
    expect(done.choices[cantrips.path]).toHaveLength(3);
    const blank = emptyBuild(1);
    expect(completeBuild(engine, blank)).toBe(blank);
  });
});

describe("default scores when picking a class", () => {
  const pick = (b: ReturnType<typeof emptyBuild>, id: string) => applyOps(b, pickClassOps(engine.reg, b, id));

  it("puts the best scores where the class needs them, again when the class changes", () => {
    const wizard = pick(emptyBuild(1), "class:wizard");
    expect(wizard.baseAbilities).toMatchObject({ int: 15, con: 14 });
    expect(pick(wizard, "class:fighter").baseAbilities).toMatchObject({ str: 15 });
  });

  it("leaves scores the player arranged alone", () => {
    const mine = arrangeAbilities([15, 14, 13, 12, 10, 8], ["cha", "wis"]);
    const b = applyOps(pick(emptyBuild(1), "class:wizard"), [{ op: "setAbilities", method: "standard", scores: mine }]);
    expect(pick(b, "class:fighter").baseAbilities).toEqual(mine);
  });
});
