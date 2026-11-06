import { applyOps, CharacterSchema, emptyBuild, Engine, EntitySchema, Glossary, localize, type BackgroundEntity, type Build, type Grant, type RulePack, type SpeciesEntity } from "@forge/core";
import { srd52 } from "@forge/pack-srd52";
import { describe, expect, it } from "vitest";
import { backgroundToForm, formToBackground, formToItem, formToSpecies, hasOtherKit, itemToForm, keepL, L, newLocalId, setL, speciesToForm } from "./templates";

const base = new Engine([srd52]);
const local = (entities: RulePack["entities"]): RulePack => ({ id: "local:homebrew", version: "1", system: srd52.system, name: "Local", entities });
const acolyte = base.reg.getOf("background", "background:acolyte")!;
const isKit = (g: Grant) => g.type === "choice" && g.id === "equipment";

describe("homebrew templates", () => {
  it("background form round-trips every official background", () => {
    for (const bg of base.reg.all("background")) {
      const back = formToBackground(backgroundToForm(bg, "zh"));
      expect(EntitySchema.safeParse(back).success, bg.id).toBe(true);
      const kinds = (e: BackgroundEntity) => (e.grants ?? []).map((g) => (g.type === "choice" ? `choice:${g.id}` : g.type === "proficiency" ? `${g.kind}:${g.key}` : g.type === "grant" ? g.entity : g.type)).sort();
      expect(kinds(back)).toEqual(kinds(bg));
    }
  });

  it("keeps an equipment choice the kit fields can't model, and adds no second one", () => {
    const odd: Grant = {
      type: "choice",
      id: "equipment",
      name: { en: "Gear", zh: "装备" },
      count: 1,
      from: {
        kind: "options",
        options: [
          { id: "a", name: { en: "Pilgrim", zh: "朝圣者" }, grants: [{ type: "item", item: "item:robe" }, { type: "tag", tag: "pilgrim" }] },
          { id: "b", name: { en: "50 GP", zh: "50 金币" }, grants: [{ type: "item", item: "item:gp", qty: 50 }] },
          { id: "c", name: { en: "Relic", zh: "圣物" }, grants: [{ type: "item", item: "item:holy-symbol" }] },
        ],
      },
    };
    const f = backgroundToForm({ ...acolyte, grants: [...acolyte.grants!.filter((g) => !isKit(g)), odd] }, "zh");
    expect(hasOtherKit(f)).toBe(true);
    expect(formToBackground({ ...f, kitGold: 5 }).grants!.filter(isKit)).toEqual([odd]);
  });

  it("a background without starting equipment doesn't gain any", () => {
    const bare: BackgroundEntity = { ...acolyte, grants: acolyte.grants!.filter((g) => !isKit(g)) };
    expect(formToBackground(backgroundToForm(bare, "zh")).grants).toEqual(bare.grants);
  });

  it("species form keeps mechanics it doesn't model", () => {
    for (const sp of base.reg.all("species")) {
      const back = formToSpecies(speciesToForm(sp, "en"));
      expect(EntitySchema.safeParse(back).success, sp.id).toBe(true);
      const count = (e: SpeciesEntity) => (e.grants ?? []).filter((g) => g.type !== "feature").length;
      expect(count(back)).toBeGreaterThanOrEqual(count(sp));
    }
  });

  it("a cloned background with changed skills derives, and survives a JSON round-trip", () => {
    const f = backgroundToForm(base.reg.getOf("background", "background:acolyte"), "zh");
    const clone = formToBackground({ ...f, id: newLocalId("background"), name: "侍僧（村规）", skills: ["insight", "history"] });
    const item = formToItem({ ...itemToForm(undefined, "zh"), name: "秘银链甲", itemType: "armor", armorCategory: "medium", ac: 15 });
    const engine = new Engine([srd52, local([clone, item])]);

    const build: Build = applyOps(emptyBuild(3), [
      { op: "setClass", id: "class:fighter" },
      { op: "setBackground", id: clone.id },
      { op: "setAbilities", method: "standard", scores: { str: 15, dex: 14, con: 13, int: 8, wis: 12, cha: 10 } },
      { op: "addItem", entry: { key: "k1", item: item.id, qty: 1, equipped: true } },
    ]);
    const s1 = engine.evaluate(build).sheet;
    expect(s1.proficiencies.some((p) => p.kind === "skill" && p.key === "history")).toBe(true);
    expect(s1.proficiencies.some((p) => p.kind === "skill" && p.key === "religion")).toBe(false);
    expect(s1.ac).toBe(15 + 2);

    // export bundle -> import on a fresh engine
    const bundle = JSON.parse(JSON.stringify({ ...engine.newCharacter("X", { level: 3 }), build, homebrew: [clone, item] }));
    expect(CharacterSchema.safeParse(bundle).success).toBe(true);
    const imported = bundle.homebrew.map((e: unknown) => EntitySchema.parse(e));
    const friend = new Engine([srd52, local(imported)]);
    expect(friend.evaluate(bundle.build).sheet.ac).toBe(s1.ac);
  });
});

describe("bilingual text", () => {
  it("editing one language keeps the other's; text without a translation stays one string", () => {
    expect(setL({ en: "Rage", zh: "狂暴" }, "zh", "怒火")).toEqual({ en: "Rage", zh: "怒火" });
    expect(setL({ en: "Rage", zh: "狂暴" }, "en", "Fury")).toEqual({ en: "Fury", zh: "狂暴" });
    expect(setL({ en: "Rage" }, "zh", "狂暴")).toEqual({ en: "Rage", zh: "狂暴" });
    expect(setL({ en: "Rage", zh: "狂暴" }, "zh", "")).toEqual({ en: "Rage", zh: "" });
    expect(setL(L("草稿"), "zh", "新稿")).toEqual(L("新稿"));
    expect(setL(L("?"), "en", "Draft")).toEqual(L("Draft"));
    expect(setL(undefined, "zh", "")).toBeUndefined();
    expect(keepL({ en: "Rage", zh: "狂暴" }, "zh", "狂暴")).toEqual({ en: "Rage", zh: "狂暴" });
  });

  it("renaming an official item in Chinese keeps its English name", () => {
    const dagger = base.reg.getOf("item", "item:dagger")!;
    expect(formToItem({ ...itemToForm(dagger, "zh"), name: "精制匕首" }, dagger, "zh").name).toEqual({ en: "Dagger", zh: "精制匕首" });
  });
});

describe("SRD glossary", () => {
  const g = new Glossary(base.reg);
  it("links Chinese and English rule terms in prose", () => {
    const ids = (text: string) => g.tokenize(text).filter((x) => typeof x !== "string").map((x) => (x as { id: string }).id);
    expect(ids("你在该检定上具有优势，并可以用附赠动作攻击。").length).toBeGreaterThanOrEqual(2);
    expect(ids("The target has Advantage and is Prone.")).toContain("condition:prone");
  });
  it("every explicit {{id}} reference in glossary text resolves", () => {
    const missing: string[] = [];
    for (const e of base.reg.all("rule")) {
      for (const t of [localize(e.text ?? "", "zh"), localize(e.text ?? "", "en")]) {
        for (const m of t.matchAll(/\{\{([^|}]+)/g)) if (!g.has(m[1]!)) missing.push(`${e.id} -> ${m[1]}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
