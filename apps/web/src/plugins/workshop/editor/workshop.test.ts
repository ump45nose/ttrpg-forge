import { applyOps, emptyBuild, Engine, EntitySchema, localize, type ChoiceGrant, type ClassEntity, type Entity, type FeatEntity, type RulePack, type Sheet, type SpellEntity, type SubclassEntity } from "@forge/core";
import { srd52 } from "@forge/pack-srd52";
import { describe, expect, it } from "vitest";
import { autofill, quickBuild } from "../../../../../../packs/srd-5.2.1/test/autofill";
import { classToForm, defaultCaster, defaultClassForm, formToClass, formToSubclass, levelsAboveMax, parseTable, reparentTags, slugOf, subclassToForm, tableFormula } from "./classTemplate";
import { abilityIncrease, choiceLists, featToForm, formToFeat, formToSpell, spellLists, spellToForm, withChoiceLists } from "./contentTemplates";
import { checkEntity, checkUserPack, ignoredKeys } from "./check";
import { blankEntity, cloneEntity, WORKSHOP_TYPES } from "./factory";
import { parseKit } from "./templates";

const base = new Engine([srd52]);
const local = (entities: Entity[]): RulePack => ({ id: "local:homebrew", version: "1", system: srd52.system, name: "Local", entities });
const errors = (s: Sheet) => s.issues.filter((i) => i.severity === "error").map((i) => `${i.path}: ${localize(i.message, "en")}`);
/** What a character sheet looks like, for comparing two derivations. */
const fingerprint = (s: Sheet) => ({
  hp: s.hpMax,
  ac: s.ac,
  saves: Object.values(s.abilities).map((a) => a.save),
  slots: s.slots,
  pact: s.pact,
  resources: s.resources.map((r) => `${r.id}:${r.max}`).sort(),
  features: s.features.map((f) => localize(f.name, "en")).sort(),
  profs: s.proficiencies.map((p) => `${p.kind}:${p.key}:${p.level}`).sort(),
  choices: s.choices.map((c) => `${c.path}=${c.selected.length}/${c.count}`).sort(),
  casting: s.spellcasting.map((c) => `${c.classId}:${c.cantripsMax}:${c.preparedMax}:${c.maxSpellLevel}`),
});

describe("workshop: class form", () => {
  it("round-trips every official class without changing what it derives", () => {
    for (const cls of base.reg.all("class")) {
      const back = formToClass(classToForm(cls, "zh"), cls, "zh");
      expect(EntitySchema.safeParse(back).success, cls.id).toBe(true);
      const overridden = new Engine([srd52, local([back])]);
      const sub = base.reg.all("subclass").find((s) => s.classId === cls.id)?.id;
      const a = base.evaluate(quickBuild(base, cls.id, sub, 8)).sheet;
      const b = overridden.evaluate(quickBuild(overridden, cls.id, sub, 8)).sheet;
      expect(fingerprint(b), cls.id).toEqual(fingerprint(a));
    }
  });

  it("an untouched starting kit stays as it was; an edited one keeps its option ids and names", () => {
    const wizard = base.reg.getOf("class", "class:wizard")!;
    const kitOf = (c: ClassEntity) => c.starting.find((g) => g.type === "choice" && g.id === "equipment")!;
    const f = classToForm(wizard, "zh");
    expect(f.hasKit).toBe(true);
    expect(kitOf(formToClass(f, wizard, "zh"))).toEqual(kitOf(wizard));
    const edited = kitOf(formToClass({ ...f, kit: f.kit.map((k) => (k.item === "item:dagger" ? { ...k, qty: 3 } : k)) }, wizard, "zh"));
    expect(edited.type === "choice" && edited.from.kind === "options" && edited.from.options.map((o) => `${o.id}:${localize(o.name, "en")}`)).toEqual(["a:Staff & Spellbook", "b:55 GP", "custom:Custom"]);
    expect(parseKit(edited)?.kit.find((k) => k.item === "item:dagger")?.qty).toBe(3);
  });

  it("per-level tables parse back from formulas", () => {
    expect(parseTable("table(@class.x.level, 2,3,4)", "x")!.slice(0, 5)).toEqual([2, 3, 4, 4, 4]);
    expect(parseTable(3, "x")![19]).toBe(3);
    expect(parseTable("table(@class.y.level, 2,3)", "x")).toBeUndefined();
    expect(tableFormula("x", [2, 3, 4, 4, 4])).toBe("table(@class.x.level, 2,3,4)");
    expect(tableFormula("x", [5, 5, 5])).toBe(5);
  });

  it("a Workshop-made caster with a feature, resource and subclass builds to level 5", () => {
    const f = defaultClassForm();
    const slug = slugOf(f.id);
    f.name = "符文师";
    f.hitDie = 8;
    f.saves = ["int", "con"];
    f.caster = { ...defaultCaster(slug, "full"), ability: "int", mode: "known", list: "wizard" };
    f.levels = {
      "1": [
        {
          type: "feature",
          id: "rune-mark",
          name: { en: "Rune Mark", zh: "符印" },
          grants: [
            { type: "resource", id: "runes", name: { en: "Runes", zh: "符文" }, max: `1 + floor(@class.${slug}.level / 2)`, recovery: [{ on: "long", amount: "all" }] },
            { type: "action", action: { id: "etch", name: { en: "Etch", zh: "刻印" }, activation: "bonus", category: "feature", cost: [{ resource: "runes" }] } },
          ],
        },
      ],
    };
    const cls = formToClass(f);
    expect(EntitySchema.safeParse(cls).success).toBe(true);
    const sub = formToSubclass({ id: "subclass:local-hrunes", name: "石之道", summary: "", text: "", classId: cls.id, levels: { "3": [{ type: "modifier", target: "ac", value: 1 }] }, tags: [] });
    expect(sub.tags).toEqual([slug]);

    const engine = new Engine([srd52, local([cls, sub])]);
    const b = autofill(
      engine,
      applyOps(emptyBuild(), [
        { op: "setAbilities", method: "standard", scores: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 } },
        { op: "setSpecies", id: "species:human" },
        { op: "setBackground", id: "background:sage" },
        { op: "setClass", id: cls.id },
        { op: "setLevel", level: 5 },
        { op: "setChoice", path: `${cls.id}@3/subclass`, selected: [sub.id] },
      ]),
    );
    const s = engine.evaluate(b).sheet;
    expect(errors(s)).toEqual([]);
    expect(s.pendingCount).toBe(0);
    expect(s.resources.find((r) => r.id === "runes")?.max).toBe(3);
    expect(s.actions.some((a) => localize(a.name, "en") === "Etch")).toBe(true);
    expect(s.slots).toEqual([4, 3, 2]);
    // known caster: one choice per growth, totalling the table at level 5
    const known = s.choices.filter((c) => c.path.includes("/ws-spells-")).reduce((n, c) => n + c.selected.length, 0);
    const cantrips = s.choices.filter((c) => c.path.includes("/ws-cantrips-")).reduce((n, c) => n + c.selected.length, 0);
    expect(known).toBe(9);
    expect(cantrips).toBe(4);
    expect(s.choices.find((c) => c.path === `${cls.id}@4/feat`)).toBeTruthy();
    // the subclass's AC bonus applies
    const plain = new Engine([srd52, local([cls, { ...sub, levels: {} }])]).evaluate(b).sheet;
    expect(s.ac).toBe(plain.ac + 1);
  });

  it("a lowered max level saves only the levels the editor still shows, and says what it leaves out", () => {
    const fighter = base.reg.getOf("class", "class:fighter")!;
    const f = { ...classToForm(fighter, "zh"), maxLevel: 4 };
    expect(levelsAboveMax(f)).toEqual([5]);
    const capped = formToClass(f, fighter, "zh");
    expect(Math.max(...Object.keys(capped.levels).map(Number))).toBe(4);
    expect(classToForm(capped, "zh").maxLevel).toBe(4);
    expect(levelsAboveMax({ ...f, maxLevel: 20 })).toEqual([]);
  });

  it("a new class's ASI choices use the SRD's choice ids", () => {
    expect(defaultClassForm().asi.map((a) => a.id)).toEqual(["feat", "feat-8", "feat-12", "feat-16", "feat-19"]);
    expect(formToClass(defaultClassForm()).levels["8"]!.some((g) => g.type === "choice" && g.id === "feat-8")).toBe(true);
  });

  it("moving a subclass to another class tags it for that class only, through later edits", () => {
    const evoker = base.reg.getOf("subclass", "subclass:evoker")!;
    // the form's way: pick the parent, then keep typing; each edit rebuilds from the live entity
    let f = subclassToForm(evoker, "zh");
    f = { ...f, classId: "class:fighter", tags: reparentTags(f.tags, f.classId, "class:fighter") };
    let live = formToSubclass(f, evoker, "zh");
    f = { ...f, name: "战法师" };
    live = formToSubclass(f, live, "zh");
    expect(live.tags).toEqual(["fighter", ...(evoker.tags ?? []).filter((x) => x !== "wizard")]);
    const engine = new Engine([srd52, local([live])]);
    const s = engine.evaluate(quickBuild(engine, "class:wizard", undefined, 3)).sheet;
    expect(engine.options(s, "class:wizard@3/subclass").some((c) => c.id === evoker.id)).toBe(false);
  });

  it("a cloned class re-points its own formulas and derives like the original", () => {
    const fighter = base.reg.getOf("class", "class:fighter")!;
    const copy = cloneEntity(fighter) as ClassEntity;
    const json = JSON.stringify(copy);
    expect(json).not.toContain("@class.fighter.");
    expect(copy.source).toBe("class:fighter");
    const engine = new Engine([srd52, local([copy])]);
    const a = base.evaluate(quickBuild(base, "class:fighter", undefined, 2)).sheet;
    const b = engine.evaluate(quickBuild(engine, copy.id, undefined, 2)).sheet;
    expect(b.resources.map((r) => r.max)).toEqual(a.resources.map((r) => r.max));
    expect(b.hpMax).toBe(a.hpMax);
  });
});

describe("workshop: saving", () => {
  it("names the JSON keys parsing would drop, and none for well-formed content", () => {
    const fireBolt = base.reg.getOf("spell", "spell:fire-bolt")!;
    const typo = JSON.parse(JSON.stringify({ ...fireBolt, levle: 0, action: { ...fireBolt.action, damge: [] } }));
    expect(ignoredKeys(typo, EntitySchema.parse(typo))).toEqual(["action.damge", "levle"]);
    const json = JSON.parse(JSON.stringify(srd52.entities));
    expect(json.flatMap((e: unknown) => ignoredKeys(e, EntitySchema.parse(e)))).toEqual([]);
  });

  it("lets new content of every type save without complaints", () => {
    for (const type of WORKSHOP_TYPES) for (const locale of ["zh", "en"] as const) expect(checkEntity(blankEntity(type, undefined, locale), base.reg.packs), type).toEqual({ errors: [], warnings: [], empty: [] });
  });

  it("stops saving on unpicked references, missing ones and broken formulas", () => {
    const feat = blankEntity("feat", undefined, "zh");
    const c = checkEntity(
      {
        ...feat,
        grants: [
          { type: "spell", spell: "" },
          { type: "spell", spell: "spell:nope" },
          { type: "modifier", target: "ac", value: "1 +" },
          { type: "feature", id: "f-x", name: "X", grants: [{ type: "item", item: "" }] },
        ],
      } as Entity,
      base.reg.packs,
    );
    expect(c.empty).toEqual([{ where: feat.id, type: "spell" }, { where: `${feat.id} › f-x`, type: "item" }]);
    expect(c.errors).toEqual([`${feat.id}: spell:nope does not exist`, expect.stringContaining(`${feat.id} modifier ac:`)]);
  });

  it("only blocks a pack on problems the edit brings in", () => {
    const old = { ...blankEntity("feat", undefined, "zh"), id: "feat:old", grants: [{ type: "grant", entity: "feat:gone" }, { type: "spell", spell: "" }] } as Entity;
    const stored = local([old]);
    expect(checkUserPack(stored, stored, base.reg.packs)).toEqual({ errors: [], warnings: ["feat:old: feat:gone does not exist"], empty: [] });
    const added = { ...blankEntity("feat", undefined, "zh"), id: "feat:new", grants: [{ type: "modifier", target: "ac", value: "(" }] } as Entity;
    const c = checkUserPack({ ...stored, entities: [old, added] }, stored, base.reg.packs);
    expect(c.errors).toEqual([expect.stringContaining("feat:new modifier ac:")]);
    expect(c.warnings).toContain("feat:old: feat:gone does not exist");
  });
});

describe("workshop: content forms", () => {
  it("spell form round-trips every SRD spell's rules", () => {
    for (const sp of base.reg.all("spell")) {
      const back = formToSpell(spellToForm(sp, "zh"), sp, "zh") as SpellEntity;
      expect(EntitySchema.safeParse(back).success, sp.id).toBe(true);
      expect(back.action ?? {}, sp.id).toEqual(sp.action ?? {});
      expect(back.components.replace(/\s/g, ""), sp.id).toBe(sp.components.replace(/\s/g, ""));
      expect(new Set(back.tags), sp.id).toEqual(new Set(sp.tags));
      expect(back.name).toEqual(sp.name);
      expect(back.castingTime).toEqual(sp.castingTime);
    }
  });

  it("feat form round-trips every SRD feat", () => {
    for (const ft of base.reg.all("feat")) {
      const back = formToFeat(featToForm(ft, "en"), ft, "en") as FeatEntity;
      expect(EntitySchema.safeParse(back).success, ft.id).toBe(true);
      expect(back.grants?.length, ft.id).toBe(ft.grants?.length ?? 0);
      expect(back.prereq?.formula, ft.id).toBe(ft.prereq?.formula);
      expect(back.tags).toContain(ft.category);
    }
  });

  it("keeps an epic boon's ability cap and the increase's own text", () => {
    const increase: ChoiceGrant = { ...abilityIncrease(["str", "dex"]), text: { en: "Increase one score by 1, to a maximum of 30.", zh: "一项属性值提升 1，至多提升至 30。" }, from: { kind: "ability", abilities: ["str", "dex"], patterns: [[1]], cap: 30 } };
    const boon: FeatEntity = { id: "feat:boon-of-test", type: "feat", category: "epic-boon", name: { en: "Boon of Test", zh: "测试恩惠" }, grants: [increase] };
    expect(formToFeat(featToForm(boon, "zh"), boon, "zh").grants).toEqual([increase]);
    expect(formToFeat({ ...featToForm(boon, "zh"), asi: ["con"] }, boon, "zh").grants).toEqual([{ ...increase, from: { kind: "ability", abilities: ["con"], patterns: [[1]], cap: 30 } }]);
  });

  it("blank entities of every Workshop type are valid; presets apply", () => {
    for (const type of WORKSHOP_TYPES) expect(EntitySchema.safeParse(blankEntity(type, undefined, "zh")).success, type).toBe(true);
    const sub = blankEntity("subclass", { classId: "class:wizard" } as Partial<Entity>, "zh") as SubclassEntity;
    expect(sub.tags).toEqual(["wizard"]);
    const spell = blankEntity("spell", { level: 0, tags: ["druid"] } as Partial<Entity>, "zh") as SpellEntity;
    expect(spellToForm(spell, "zh").lists).toEqual(["druid"]);
    expect(spell.level).toBe(0);
  });

  it("adding a spell list to Evoker Savant's choice keeps it to evocation spells", () => {
    const evoker = base.reg.getOf("subclass", "subclass:evoker")!;
    const savant = Object.values(evoker.levels).flat().find((g) => g.type === "choice" && g.from.kind === "entity" && g.from.tags?.includes("evocation"));
    if (savant?.type !== "choice" || savant.from.kind !== "entity") throw new Error("Evoker Savant choice not found");
    const lists = spellLists(base.reg);
    const isList = (tag: string) => lists.some((l) => l.id === tag);
    expect(choiceLists(savant.from, isList)).toEqual(["wizard"]);
    const both = withChoiceLists(savant.from, ["wizard", "sorcerer"], isList);
    expect(both).toMatchObject({ tags: ["evocation"], anyTags: ["wizard", "sorcerer"] });
    expect(choiceLists(both, isList)).toEqual(["wizard", "sorcerer"]);
    const back = withChoiceLists(both, ["wizard"], isList);
    expect(back.tags).toEqual(["evocation", "wizard"]);
    expect(back.anyTags).toBeUndefined();
  });

  it("a new spell on a class list shows up in that class's choices", () => {
    const spell = formToSpell({ ...spellToForm(undefined, "zh"), id: "spell:local-hfrost", name: "霜息", level: 1, lists: ["wizard"], resolve: "save", saveAbility: "con", damage: [{ dice: "3d6", type: "cold" }] }, undefined, "zh");
    const engine = new Engine([srd52, local([spell])]);
    const s = engine.evaluate(quickBuild(engine, "class:wizard", undefined, 1)).sheet;
    const book = s.choices.find((c) => c.choice.from.kind === "entity" && c.choice.from.entityType === "spell" && c.count >= 6);
    expect(book).toBeTruthy();
    expect(engine.options(s, book!.path).some((c) => c.id === spell.id)).toBe(true);
  });
});
