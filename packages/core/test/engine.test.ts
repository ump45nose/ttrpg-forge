import { describe, expect, it } from "vitest";
import {
  applyOps,
  attackParts,
  canUse,
  damageParts,
  emptyBuild,
  Engine,
  flatTotal,
  gearIssues,
  localize,
  parseCharacter,
  parseRulePack,
  partsExpr,
  type Build,
  type BuildOp,
  type CasterProgression,
  type Entity,
  type Grant,
  type Sheet,
} from "../src";
import { fixturePack } from "./fixture";

const engine = new Engine([fixturePack]);

/** Level 3 dwarf soldier fighter (champion) in chain mail with Defense. */
function fighter(): Build {
  return applyOps(emptyBuild(), [
    { op: "setAbilities", method: "standard", scores: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 } },
    { op: "setSpecies", id: "species:dwarf" },
    { op: "setBackground", id: "background:soldier" },
    { op: "setClass", id: "class:fighter" },
    { op: "setLevel", level: 3 },
    { op: "setChoice", path: "background:soldier/ability", selected: ["str:2", "con:1"] },
    { op: "setChoice", path: "class:fighter/skills", selected: ["perception", "survival"] },
    { op: "setChoice", path: "class:fighter@1/fighting-style", selected: ["feat:defense"] },
    { op: "setChoice", path: "class:fighter@3/subclass", selected: ["subclass:champion"] },
  ]);
}

/** Level 1 human soldier wizard. */
function wizard(): Build {
  return applyOps(emptyBuild(), [
    { op: "setAbilities", method: "standard", scores: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 } },
    { op: "setSpecies", id: "species:human" },
    { op: "setBackground", id: "background:soldier" },
    { op: "setClass", id: "class:wizard" },
    { op: "setChoice", path: "background:soldier/ability", selected: ["str:1", "dex:1", "con:1"] },
    { op: "setChoice", path: "class:wizard@1/cantrips", selected: ["spell:fire-bolt", "spell:light", "spell:mage-hand"] },
    {
      op: "setChoice",
      path: "class:wizard@1/spellbook",
      selected: ["spell:magic-missile", "spell:shield", "spell:sleep", "spell:detect-magic", "spell:mage-armor", "spell:burning-hands"],
    },
    { op: "setPrepared", classId: "class:wizard", spells: ["spell:magic-missile", "spell:shield", "spell:sleep", "spell:burning-hands"] },
  ]);
}

describe("derive: fighter golden sheet", () => {
  const { sheet, issues } = engine.evaluate(fighter());

  it("is complete and valid", () => {
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(sheet.pendingCount).toBe(0);
  });
  it("abilities include background increases", () => {
    expect(sheet.abilities.str).toMatchObject({ score: 17, mod: 3, save: 5, saveProf: true });
    expect(sheet.abilities.con).toMatchObject({ score: 15, mod: 2, save: 4 });
    expect(sheet.abilities.dex).toMatchObject({ score: 13, mod: 1, save: 1, saveProf: false });
  });
  it("hp = 10 + 6 + 6 + con×3 + dwarven toughness", () => {
    expect(sheet.hpMax).toBe(10 + 6 + 6 + 6 + 3);
  });
  it("a rolled Hit Die counts between 1 and the die", () => {
    const b = applyOps(fighter(), engine.hpMethodOps(fighter(), "rolled", [12, -3]));
    expect(engine.evaluate(b).sheet.hpMax).toBe(10 + 10 + 1 + 6 + 3);
  });
  it("ac = chain mail + defense, with provenance", () => {
    expect(sheet.ac).toBe(17);
    const parts = sheet.explain("ac").filter((c) => c.active && !c.superseded);
    expect(parts.map((p) => p.value)).toEqual([16, 1]);
  });
  it("initiative includes Alert (origin feat via background)", () => {
    expect(sheet.initiative).toBe(1 + 2);
  });
  it("skills and passives", () => {
    expect(sheet.skills.athletics!.value).toBe(5);
    expect(sheet.skills.perception).toMatchObject({ value: 3, prof: "proficient", passive: 13 });
    expect(sheet.skills.stealth!.prof).toBeNull();
  });
  it("species senses and tags", () => {
    expect(sheet.senses.darkvision).toBe(120);
    expect(sheet.tags).toContain("resist:poison");
  });
  it("resources scale with level tables", () => {
    const r = Object.fromEntries(sheet.resources.map((x) => [x.id, x.max]));
    expect(r).toMatchObject({ "second-wind": 2, "action-surge": 1, "hitdie:d10": 3 });
  });
  it("resolves actions: weapon attack, feature heal, basic", () => {
    const sword = sheet.actions.find((a) => a.id.startsWith("weapon:"))!;
    expect(sword.attack).toEqual({ bonus: 5, kind: "melee" });
    expect(sword.damage).toEqual([{ dice: "1d8+3", type: "slashing" }]);
    expect(sword.weapon?.versatile).toBe("1d10+3");
    const sw = sheet.actions.find((a) => a.name === "Second Wind")!;
    expect(sw.heal?.dice).toBe("1d10+3");
    expect(sw.costs).toEqual([{ economy: "bonus" }, { resource: "second-wind", amount: 1 }]);
    expect(sheet.actions.some((a) => a.category === "basic")).toBe(true);
  });
  it("subclass features apply from the subclass level", () => {
    expect(sheet.features.map((f) => f.name)).toContain("Improved Critical");
    expect(sheet.classes[0]).toMatchObject({ id: "class:fighter", level: 3, subclass: "subclass:champion" });
  });
  it("conditional modifiers are explained even when inactive", () => {
    const b = applyOps(fighter(), [{ op: "setEquipped", key: "class:fighter/item:chain-mail", equipped: false }]);
    const s = engine.evaluate(b).sheet;
    expect(s.ac).toBe(10 + 1);
    const defense = s.explain("ac").find((c) => c.label === "Defense")!;
    expect(defense.active).toBe(false);
  });
});

describe("derive: wizard spellcasting", () => {
  const { sheet, issues } = engine.evaluate(wizard());

  it("valid level 1 wizard", () => {
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(sheet.pendingCount).toBe(0);
  });
  it("spell dc / attack / slots", () => {
    expect(sheet.spellcasting[0]).toMatchObject({ dc: 12, attack: 4, cantripsMax: 3, preparedMax: 4, maxSpellLevel: 1 });
    expect(sheet.slots).toEqual([2]);
  });
  it("only prepared spells become actions", () => {
    const names = sheet.actions.filter((a) => a.category === "spell").map((a) => a.name);
    expect(names).toContain("Magic Missile");
    expect(names).not.toContain("Mage Armor");
    const mm = sheet.actions.find((a) => a.name === "Magic Missile")!;
    expect(mm.costs).toEqual([{ economy: "action" }, { slot: 1 }]);
    expect(mm.spell?.upcastDamage).toBe("1d4+1");
    const sleep = sheet.actions.find((a) => a.name === "Sleep")!;
    expect(sleep.save).toMatchObject({ ability: "wis", dc: 12 });
  });
  it("cantrips scale with character level", () => {
    const fb = (b: Build) => engine.evaluate(b).sheet.actions.find((a) => a.name === "Fire Bolt" || (typeof a.name === "object" && a.name.en === "Fire Bolt"))!;
    expect(fb(wizard()).damage![0]!.dice).toBe("1d10");
    expect(fb(wizard()).attack!.bonus).toBe(4);
    expect(fb(applyOps(wizard(), [{ op: "setLevel", level: 5 }])).damage![0]!.dice).toBe("2d10");
  });
  it("level 3: slots grow and new choices are pending", () => {
    const s = engine.evaluate(applyOps(wizard(), [{ op: "setLevel", level: 3 }])).sheet;
    expect(s.slots).toEqual([4, 2]);
    expect(s.pendingCount).toBe(4);
  });
});

describe("derive: spell attack bonuses", () => {
  const e = new Engine([
    fixturePack,
    {
      id: "test:focus",
      version: "1",
      system: "dnd5e-2024",
      name: "test",
      entities: [
        { id: "effect:focus", type: "effect", name: "Focus", grants: [{ type: "modifier", target: "attack.spell", value: 2 }] },
        { id: "effect:old-focus", type: "effect", name: "Old focus", grants: [{ type: "modifier", target: "spell.attack", value: 1 }] },
        { id: "species:gifted", type: "species", name: "Gifted", size: "Medium", speed: 30, grants: [{ type: "spell", spell: "spell:fire-bolt", ability: "wis" }] },
      ],
    },
  ]);
  const sheetWith = (...effects: string[]) => {
    const build = applyOps(wizard(), [{ op: "setSpecies", id: "species:gifted" }]);
    return e.play({ ...e.newCharacter("T"), build, play: effects.map((effect, i) => ({ id: `e${i}`, at: i, type: "effect.add" as const, effect })) }).sheet;
  };
  /** Fire Bolt from the wizard class (Int) or from the species (its own Wis). */
  const bolt = (s: Sheet, ability: "int" | "wis") => s.actions.find((a) => a.spell?.id === "spell:fire-bolt" && a.spell.ability === ability)!;

  it("@attack.spell and @spell.attack both add to every spell attack", () => {
    const base = sheetWith();
    const s = sheetWith("effect:focus", "effect:old-focus");
    expect(s.spellcasting[0]!.attack).toBe(base.spellcasting[0]!.attack + 3);
    expect(bolt(s, "int").attack!.bonus).toBe(bolt(base, "int").attack!.bonus + 3);
    expect(bolt(s, "wis").attack!.bonus).toBe(bolt(base, "wis").attack!.bonus + 3);
  });
  it("the roll breakdown names both bonuses", () => {
    const s = sheetWith("effect:focus", "effect:old-focus");
    for (const a of [bolt(s, "int"), bolt(s, "wis")]) {
      const parts = attackParts(s, a);
      expect(parts.map((p) => p.label)).toEqual(expect.arrayContaining(["Focus", "Old focus"]));
      expect(parts.some((p) => localize(p.label, "en") === "Other bonuses")).toBe(false);
      expect(flatTotal(parts)).toBe(a.attack!.bonus);
    }
  });
});

describe("derive: a class id without the class: prefix", () => {
  const e = new Engine([
    fixturePack,
    {
      id: "test:mage",
      version: "1",
      system: "dnd5e-2024",
      name: "test",
      entities: [
        {
          id: "brew:mage",
          type: "class",
          name: "Mage",
          hitDie: 6,
          primaryAbility: ["int"],
          subclassLevel: 3,
          starting: [],
          multiclass: [],
          levels: {
            "1": [
              { type: "spellcasting", classId: "brew:mage", ability: "int", progression: "full", list: "wizard", mode: "known" },
              { type: "spell", spell: "spell:fire-bolt" },
              { type: "choice", id: "spells", name: "Spells", count: 1, from: { kind: "entity", entityType: "spell", tags: ["wizard"], minLevel: 1, maxLevel: 1 } },
            ],
          },
        },
      ],
    },
  ]);
  it("still casts the spells it grants with its own ability", () => {
    const { sheet } = e.evaluate(
      applyOps(emptyBuild(), [
        { op: "setAbilities", method: "standard", scores: { str: 8, dex: 14, con: 13, int: 12, wis: 10, cha: 15 } },
        { op: "setClass", id: "brew:mage" },
        { op: "setChoice", path: "brew:mage@1/spells", selected: ["spell:magic-missile"] },
      ]),
    );
    expect(sheet.spellcasting[0]).toMatchObject({ classId: "brew:mage", dc: 11 });
    for (const id of ["spell:fire-bolt", "spell:magic-missile"]) expect(sheet.spells.find((s) => s.spellId === id)).toMatchObject({ classId: "brew:mage", ability: "int", dc: 11 });
  });
});

describe("derive: multiclass spellcasting (2024 rules)", () => {
  const caster = (id: string, levels: Record<string, Grant[]>): Entity => ({ id, type: "class", name: id, hitDie: 8, primaryAbility: ["int"], subclassLevel: 3, starting: [], multiclass: [], levels });
  const casting = (classId: string, progression: CasterProgression): Grant => ({ type: "spellcasting", classId, ability: "int", progression, list: "wizard", mode: "known" });
  const e = new Engine([
    fixturePack,
    {
      id: "test:casters",
      version: "1",
      system: "dnd5e-2024",
      name: "test",
      entities: [
        caster("class:knight", { "3": [casting("class:knight", "third")] }),
        caster("class:hexer", { "1": [casting("class:hexer", "pact")] }),
        caster("class:adept", { "1": [casting("class:adept", "none")], "2": [casting("class:adept", "half")] }),
      ],
    },
  ]);
  const sheetOf = (...classes: [string, number][]) => {
    const [[first, n], ...rest] = classes as [[string, number], ...[string, number][]];
    const ops: BuildOp[] = [{ op: "setClass", id: first }, { op: "setLevel", level: n }];
    for (const [classId, k] of rest) for (let i = 0; i < k; i++) ops.push({ op: "addLevel", classId });
    return e.evaluate(applyOps(emptyBuild(), ops)).sheet;
  };

  it("Pact Magic does not combine with Spellcasting slots", () => {
    expect(sheetOf(["class:knight", 4]).slots).toEqual([3]);
    const s = sheetOf(["class:knight", 4], ["class:hexer", 1]);
    expect(s.slots).toEqual([3]);
    expect(s.pact).toEqual({ count: 1, level: 1 });
  });
  it("two Spellcasting classes combine (one-third rounds down)", () => {
    expect(sheetOf(["class:knight", 6]).slots).toEqual([3]);
    expect(sheetOf(["class:knight", 6], ["class:wizard", 1]).slots).toEqual([4, 2]);
  });
  it("each class's highest spell level follows its own table; only the slots combine", () => {
    const s = sheetOf(["class:knight", 7], ["class:wizard", 1]);
    expect(s.slots).toEqual([4, 2]);
    expect(s.spellcasting.find((x) => x.classId === "class:knight")?.maxSpellLevel).toBe(2);
    expect(s.stats.get("spell.knight.max-level")).toBe(2);
  });
  it("a later spellcasting grant of the same class decides its slots", () => {
    const s = sheetOf(["class:adept", 2]);
    expect(s.slots).toEqual([2]);
    expect(s.spellcasting[0]?.maxSpellLevel).toBe(1);
  });
});

describe("validation & choices", () => {
  it("rejects spells above the allowed level", () => {
    const b = applyOps(wizard(), [{ op: "setChoice", path: "class:wizard@1/spellbook", selected: ["spell:misty-step"] }]);
    const { issues } = engine.evaluate(b);
    expect(issues.some((i) => i.code === "invalid-selection")).toBe(true);
  });
  it("rejects bad ability distributions", () => {
    const b = applyOps(fighter(), [{ op: "setChoice", path: "background:soldier/ability", selected: ["str:2", "dex:2"] }]);
    expect(engine.evaluate(b).issues.some((i) => i.code === "ability-choice")).toBe(true);
  });
  it("flags over-prepared spells", () => {
    const b = applyOps(wizard(), [
      { op: "setPrepared", classId: "class:wizard", spells: ["spell:magic-missile", "spell:shield", "spell:sleep", "spell:burning-hands", "spell:mage-armor"] },
    ]);
    expect(engine.evaluate(b).issues.some((i) => i.code === "too-many-prepared")).toBe(true);
  });
  it("point buy budget", () => {
    const b = applyOps(fighter(), [{ op: "setAbilities", method: "pointbuy", scores: { str: 15, dex: 15, con: 15, int: 10, wis: 8, cha: 8 } }]);
    expect(engine.evaluate(b).issues.some((i) => i.code === "pointbuy-budget")).toBe(true);
  });
  it("skill candidates explain why an option is unavailable", () => {
    const { sheet } = engine.evaluate(fighter());
    const opts = engine.options(sheet, "class:fighter/skills");
    const athletics = opts.find((o) => o.id === "athletics")!;
    expect(athletics.valid).toBe(false); // already from Soldier background
    expect(opts.find((o) => o.id === "perception")).toMatchObject({ selected: true, valid: true });
  });
  it("fighting style candidates come from tags", () => {
    const { sheet } = engine.evaluate(fighter());
    expect(engine.options(sheet, "class:fighter@1/fighting-style").map((o) => o.id).sort()).toEqual(["feat:archery", "feat:defense"]);
  });
  it("detects missing entities instead of crashing", () => {
    const b = applyOps(fighter(), [{ op: "setSpecies", id: "species:nope" }]);
    expect(engine.evaluate(b).issues.some((i) => i.code === "missing-entity")).toBe(true);
  });
});

describe("preview diff", () => {
  it("explains what a fighting style changes", () => {
    const base = applyOps(fighter(), [{ op: "setChoice", path: "class:fighter@1/fighting-style", selected: [] }]);
    const { sheet, issues } = engine.evaluate(base);
    const p = engine.preview(base, sheet, [{ op: "toggleChoice", path: "class:fighter@1/fighting-style", id: "feat:defense", max: 1 }], issues);
    expect(p.diff.stats).toEqual([expect.objectContaining({ stat: "ac", before: 16, after: 17, delta: 1 })]);
    expect(p.diff.entities.added.map((e) => e.name)).toEqual(["Defense"]);
    expect(p.diff.choices.removed.map((c) => c.id)).toEqual(["class:fighter@1/fighting-style"]);
  });
  it("level up preview lists new features, resources and hp", () => {
    const b = applyOps(fighter(), [{ op: "setLevel", level: 1 }]);
    const { sheet } = engine.evaluate(b);
    const p = engine.preview(b, sheet, [{ op: "addLevel", classId: "class:fighter" }]);
    expect(p.diff.stats.find((s) => s.stat === "hp.max")?.delta).toBe(6 + 2 + 1);
    expect(p.diff.features.added.map((f) => f.name)).toContain("Action Surge");
    expect(p.diff.resources.added.map((r) => r.id)).toContain("action-surge");
  });
  it("a class's spell save DC and attack change under their stat ids", () => {
    const b = wizard();
    const { sheet } = engine.evaluate(b);
    const p = engine.preview(b, sheet, [{ op: "setAbilities", scores: { int: 16 } }]);
    expect(p.diff.stats).toEqual(
      expect.arrayContaining([expect.objectContaining({ stat: "spell.wizard.dc", before: 12, after: 13 }), expect.objectContaining({ stat: "spell.wizard.attack", before: 4, after: 5 })]),
    );
    expect(p.sheet.stats.get("spell.wizard.dc")).toBe(13);
  });
  it("skills are named the way the system names them", () => {
    const b = fighter();
    const { sheet } = engine.evaluate(b);
    const p = engine.preview(b, sheet, [{ op: "setChoice", path: "class:fighter/skills", selected: ["perception", "acrobatics"] }]);
    expect(p.diff.stats.find((s) => s.stat === "skill.acrobatics")?.label).toEqual({ en: "Acrobatics", zh: "特技" });
  });
  it("no-op previews are empty", () => {
    const b = fighter();
    const { sheet } = engine.evaluate(b);
    expect(engine.preview(b, sheet, []).diff.empty).toBe(true);
  });
});

describe("pack schema", () => {
  it("accepts the fixture pack", () => {
    const r = parseRulePack(JSON.parse(JSON.stringify(fixturePack)));
    if (!r.ok) console.error(r.errors);
    expect(r.ok).toBe(true);
  });
  it("rejects malformed packs with paths", () => {
    const r = parseRulePack({ id: "x", version: "1", system: "dnd5e-2024", name: "x", entities: [{ id: "a", type: "class", name: "A" }] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatch(/entities\.0/);
  });
  it("matches the TypeScript types: grant matchers name a grant type, choices may offer rules", () => {
    const pack = (over: object) => parseRulePack({ id: "x", version: "1", system: "dnd5e-2024", name: "x", entities: [], ...over });
    expect(pack({ patches: [{ target: "class:fighter", grants: { remove: [{ type: "feature", id: "second-wind" }] } }] }).ok).toBe(true);
    const typo = pack({ patches: [{ target: "class:fighter", grants: { remove: [{ type: "features", id: "second-wind" }] } }] });
    expect(!typo.ok && typo.errors[0]).toMatch(/^patches\.0\.grants\.remove\.0\.type/);
    const lore = { id: "feat:lore", type: "feat", name: "Lore", category: "general", grants: [{ type: "choice", id: "topic", name: "Topic", count: 1, from: { kind: "entity", entityType: "rule" } }] };
    expect(pack({ entities: [lore] }).ok).toBe(true);
  });
  it("later packs override entities by id (homebrew)", () => {
    const brew = { ...fixturePack, id: "brew", entities: [{ ...fixturePack.entities.find((e) => e.id === "feat:alert")!, grants: [{ type: "modifier" as const, target: "initiative", value: 5 }] }] };
    const e = new Engine([fixturePack, brew]);
    expect(e.evaluate(fighter()).sheet.initiative).toBe(1 + 5);
    expect(e.reg.packOf("feat:alert")).toBe("brew");
  });
  it("bilingual search", () => {
    expect(engine.reg.search("警觉").map((e) => e.id)).toEqual(["feat:alert"]);
    expect(engine.reg.search("fire", "spell").map((e) => e.id)).toEqual(["spell:fire-bolt"]);
  });
});

describe("derive: broken pack formulas", () => {
  const e = new Engine([
    fixturePack,
    {
      id: "test:broken",
      version: "1",
      system: "dnd5e-2024",
      name: "test",
      entities: [
        {
          id: "species:odd",
          type: "species",
          name: "Odd",
          size: "Medium",
          speed: 30,
          grants: [
            { type: "resource", id: "resource:broken", name: "Broken", max: "1 +", recovery: [{ on: "long", amount: "all" }] },
            { type: "action", action: { id: "action:broken", name: "Broken strike", activation: "action", attack: { bonus: "@prof +", kind: "melee" }, damage: [{ dice: "1d6", type: "bludgeoning" }] } },
            { type: "action", action: { id: "action:broken-damage", name: "Broken damage", activation: "action", damage: [{ dice: "[[3 /]]d6", type: "fire" }, { dice: "1d6 + oops", type: "cold" }] } },
            { type: "dice", on: ["damage"], dice: "[[2 *]]d4", label: "Broken dice" },
            { type: "dice", on: ["attack"], dice: "1d4 + oops", label: "Not dice" },
            { type: "choice", id: "odd-pick", name: "Pick", count: "max(1,", from: { kind: "entity", entityType: "feat" } },
            { type: "modifier", target: "ac", value: 1 },
          ],
        },
      ],
    },
  ]);

  it("count as 0 with a sheet warning instead of throwing", () => {
    const base = e.evaluate(fighter()).sheet;
    const { sheet } = e.evaluate(applyOps(fighter(), [{ op: "setSpecies", id: "species:odd" }]));
    expect(sheet.resources.find((r) => r.id === "resource:broken")!.max).toBe(0);
    expect(sheet.actions.find((a) => a.id.endsWith("#action:broken"))!.attack!.bonus).toBe(0);
    expect(sheet.dice.some((d) => d.label === "Broken dice")).toBe(false);
    expect(sheet.ac).toBe(base.ac + 1);
    for (const f of ["1 +", "@prof +", "2 *", "max(1,"]) expect(sheet.warnings.join("\n")).toContain(`formula "${f}"`);
  });
  it("dice that don't resolve roll none, with a sheet warning, instead of breaking the roll breakdown", () => {
    const { sheet } = e.evaluate(applyOps(fighter(), [{ op: "setSpecies", id: "species:odd" }]));
    const a = sheet.actions.find((x) => x.id.endsWith("#action:broken-damage"))!;
    expect(a.damage!.map((d) => d.dice)).toEqual(["0", "0"]);
    expect(damageParts(sheet, a)).toEqual([]);
    expect(sheet.dice.some((d) => d.label === "Not dice")).toBe(false);
    const warnings = sheet.warnings.join("\n");
    for (const w of ['formula "3 /"', 'Invalid dice expression "1d6 + oops"', 'Invalid dice expression "1d4 + oops"']) expect(warnings).toContain(w);
  });
});

describe("derive: weapon damage", () => {
  it("a negative ability modifier comes off the roll and leaves a dice expression", () => {
    const b = applyOps(fighter(), [{ op: "setAbilities", scores: { str: 6 } }, { op: "addItem", entry: { key: "t/longsword", item: "item:longsword", qty: 1, equipped: true } }]);
    const { sheet } = engine.evaluate(b);
    const a = sheet.actions.find((x) => x.id === "weapon:t/longsword")!;
    expect(a.weapon!.mod).toBe(-1);
    expect(a.damage![0]!.dice).toBe("1d8-1");
    expect(partsExpr(damageParts(sheet, a))).toBe("1d8-1");
  });
});

describe("character import", () => {
  const exported = (play: unknown[]): unknown => JSON.parse(JSON.stringify({ ...engine.newCharacter("T"), build: fighter(), play }));
  const valid = [
    { id: "a", at: 1, type: "hp.damage", amount: 5, damageType: "fire" },
    { id: "b", at: 2, type: "action.use", action: "action:second-wind", costs: [{ economy: "bonus" }], effects: [{ effect: "effect:x", rounds: 10 }], fromNewerVersion: true },
    { id: "c", at: 3, type: "revert", target: "a" },
  ];

  it("keeps valid play events, fields it does not know included", () => {
    const r = parseCharacter(exported(valid));
    expect(r.ok && r.value.play).toEqual(valid);
    expect(r.ok && r.warnings).toBeUndefined();
  });
  it("drops malformed or unknown play events with a warning instead of breaking replay", () => {
    const r = parseCharacter(
      exported([valid[0], { id: "x", at: 4, type: "action.use", action: "action:attack" }, { id: "y", at: 5, type: "spell.channel" }, { id: "z", at: 6, type: "hp.heal", amount: "lots" }, valid[1]]),
    );
    if (!r.ok) throw new Error(r.errors.join("\n"));
    expect(r.value.play.map((e) => e.id)).toEqual(["a", "b"]);
    expect(r.warnings).toHaveLength(3);
    expect(r.warnings![0]).toMatch(/^play\.1: .*action\.use.*costs/);
    expect(r.warnings![1]).toMatch(/^play\.2: .*unknown type "spell\.channel"/);
    expect(r.warnings![2]).toMatch(/^play\.3: .*hp\.heal.*amount/);
    expect(() => engine.play(r.value)).not.toThrow();
  });
  it("still rejects a character that is broken outside the log", () => {
    const r = parseCharacter({ ...(exported(valid) as object), build: { levels: "lots" } });
    expect(r.ok).toBe(false);
  });
});

describe("derive: armor training and Strength (2024 rules)", () => {
  const wear = (b: Build, item: string) => applyOps(b, [{ op: "addItem", entry: { key: `t/${item}`, item, qty: 1, equipped: true } }]);

  it("an untrained shield adds no AC and says why", () => {
    const before = engine.evaluate(wizard()).sheet;
    const { sheet } = engine.evaluate(wear(wizard(), "item:shield"));
    expect(sheet.ac).toBe(before.ac);
    expect(gearIssues(sheet, "t/item:shield").map((i) => i.code)).toEqual(["shield-proficiency"]);
  });

  it("heavy armor below its Strength score costs 10 ft; untrained armor stops spellcasting", () => {
    const { sheet, state } = engine.play({ ...engine.newCharacter("T"), build: wear(wizard(), "item:chain-mail") });
    expect(sheet.speed.walk).toBe(20);
    expect(gearIssues(sheet, "t/item:chain-mail").map((i) => i.code).sort()).toEqual(["armor-proficiency", "armor-strength"]);
    const missile = sheet.actions.find((a) => a.spell?.id === "spell:magic-missile")!;
    expect(canUse(missile, state, sheet).ok).toBe(false);
  });

  it("strong enough and trained: no penalty", () => {
    const { sheet } = engine.evaluate(fighter());
    expect(sheet.speed.walk).toBe(30);
    expect(sheet.issues.filter((i) => i.code.startsWith("armor") || i.code.startsWith("shield"))).toEqual([]);
  });
});
