import { describe, expect, it } from "vitest";
import {
  actionUseEvent,
  adjustDamage,
  applyOps,
  canUse,
  concentrationDC,
  emptyBuild,
  Engine,
  hpCurrent,
  makeEvent,
  pactRemaining,
  redoTarget,
  resourceRemaining,
  revertedIds,
  slotsRemaining,
  undoTarget,
  uniqueEvents,
  type Character,
  type NewEvent,
  type RulePack,
} from "../src";
import { fixturePack } from "./fixture";

const engine = new Engine([fixturePack]);

function character(classId: "class:fighter" | "class:wizard", level: number): Character {
  const c = engine.newCharacter("Test");
  c.build = applyOps(emptyBuild(), [
    { op: "setSpecies", id: "species:dwarf" },
    { op: "setClass", id: classId },
    { op: "setLevel", level },
    {
      op: "setChoice",
      path: "class:wizard@1/spellbook",
      selected: ["spell:magic-missile", "spell:shield", "spell:sleep", "spell:detect-magic", "spell:mage-armor", "spell:burning-hands"],
    },
    { op: "setPrepared", classId: "class:wizard", spells: ["spell:magic-missile", "spell:sleep", "spell:detect-magic"] },
  ]);
  return c;
}

let t = 1_700_000_000_000;
const push = (c: Character, e: NewEvent) => {
  const ev = makeEvent(e, t++);
  c.play.push(ev);
  return ev;
};

describe("play: hp", () => {
  it("damage, temp hp absorb first, heal caps at max", () => {
    const c = character("class:fighter", 1);
    const max = engine.play(c).sheet.hpMax; // 10 + 1 con + 1 toughness
    expect(max).toBe(12);
    push(c, { type: "hp.damage", amount: 4 });
    push(c, { type: "hp.temp", amount: 5 });
    push(c, { type: "hp.temp", amount: 3 }); // temp hp don't stack
    push(c, { type: "hp.damage", amount: 7 });
    let { sheet, state } = engine.play(c);
    expect(state.temp).toBe(0);
    expect(hpCurrent(state, sheet)).toBe(12 - 4 - 2);
    push(c, { type: "hp.damage", amount: 99 });
    ({ sheet, state } = engine.play(c));
    expect(hpCurrent(state, sheet)).toBe(0);
    push(c, { type: "hp.heal", amount: 3 });
    ({ sheet, state } = engine.play(c));
    expect(hpCurrent(state, sheet)).toBe(3);
  });
});

describe("play: resources & rests", () => {
  it("actions spend resources, block when empty, rests restore", () => {
    const c = character("class:fighter", 2);
    const { sheet } = engine.play(c);
    const sw = sheet.actions.find((a) => a.name === "Second Wind")!;
    push(c, { type: "action.use", action: sw.id, costs: sw.costs });
    push(c, { type: "action.use", action: sw.id, costs: sw.costs });
    let { state } = engine.play(c);
    expect(resourceRemaining(state, sheet, "second-wind")).toBe(0);
    expect(canUse(sw, state, sheet).ok).toBe(false);
    push(c, { type: "rest", kind: "short" });
    ({ state } = engine.play(c));
    expect(resourceRemaining(state, sheet, "second-wind")).toBe(1);
    push(c, { type: "rest", kind: "long" });
    ({ state } = engine.play(c));
    expect(resourceRemaining(state, sheet, "second-wind")).toBe(2);
  });

  it("action economy warns (does not block) in combat and resets on turn start", () => {
    const c = character("class:fighter", 1);
    const { sheet } = engine.play(c);
    const sword = sheet.actions.find((a) => a.id.startsWith("weapon:"))!;
    push(c, { type: "combat.start" });
    push(c, { type: "action.use", action: sword.id, costs: sword.costs });
    let { state } = engine.play(c);
    const check = canUse(sword, state, sheet);
    expect(check.ok).toBe(true);
    expect(check.warnings).toHaveLength(1);
    push(c, { type: "turn.start" });
    ({ state } = engine.play(c));
    expect(state.economy.action).toBe(false);
    expect(state.round).toBe(2);
  });

  it("spell slots with upcasting", () => {
    const c = character("class:wizard", 3);
    const { sheet } = engine.play(c);
    const mm = sheet.actions.find((a) => a.name === "Magic Missile")!;
    push(c, { type: "action.use", action: mm.id, costs: mm.costs, slotLevel: 2 });
    push(c, { type: "action.use", action: mm.id, costs: mm.costs });
    const { state } = engine.play(c);
    expect(slotsRemaining(state, sheet)).toEqual([3, 1]);
  });
});

describe("play: Pact Magic slots", () => {
  const e = new Engine([
    fixturePack,
    {
      id: "test:pact",
      version: "1",
      system: "dnd5e-2024",
      name: "test",
      entities: [
        {
          id: "class:hexer",
          type: "class",
          name: "Hexer",
          hitDie: 8,
          primaryAbility: ["cha"],
          subclassLevel: 3,
          starting: [],
          multiclass: [],
          levels: { "1": [{ type: "spellcasting", classId: "class:hexer", ability: "cha", progression: "pact", list: "wizard", mode: "known" }] },
        },
      ],
    },
  ]);
  /** Wizard levels for regular slots, then five Hexer levels: two level 3 pact slots. */
  const caster = (wizardLevels: number) => {
    const c = character("class:wizard", wizardLevels);
    c.build = applyOps(c.build, Array.from({ length: 5 }, () => ({ op: "addLevel" as const, classId: "class:hexer" })));
    return c;
  };

  it("a pact pip spends and restores a pact slot even when a regular slot of that level is free", () => {
    const c = caster(5);
    let { sheet, state } = e.play(c);
    expect(sheet.slots).toEqual([4, 3, 2]);
    expect(sheet.pact).toEqual({ count: 2, level: 3 });
    push(c, { type: "slot.spend", level: 3, pact: true });
    ({ state } = e.play(c));
    expect(pactRemaining(state, sheet)).toBe(1);
    expect(slotsRemaining(state, sheet)).toEqual([4, 3, 2]);
    push(c, { type: "slot.spend", level: 3 });
    push(c, { type: "slot.restore", level: 3, pact: true });
    ({ state } = e.play(c));
    expect(pactRemaining(state, sheet)).toBe(2);
    expect(slotsRemaining(state, sheet)).toEqual([4, 3, 1]);
  });

  it("without the flag a regular slot goes first, then a pact slot, as old logs recorded", () => {
    const c = caster(5);
    for (let i = 0; i < 3; i++) push(c, { type: "slot.spend", level: 3 });
    let { sheet, state } = e.play(c);
    expect(slotsRemaining(state, sheet)).toEqual([4, 3, 0]);
    expect(pactRemaining(state, sheet)).toBe(1);
    push(c, { type: "slot.restore", level: 3 });
    ({ state } = e.play(c));
    expect(slotsRemaining(state, sheet)).toEqual([4, 3, 1]);
    expect(pactRemaining(state, sheet)).toBe(1);
  });

  it("restoring a slot above the pact level never hands back a pact slot", () => {
    const c = caster(5);
    push(c, { type: "slot.spend", level: 3, pact: true });
    push(c, { type: "slot.restore", level: 4 });
    const { sheet, state } = e.play(c);
    expect(pactRemaining(state, sheet)).toBe(1);
  });

  it("canUse and spending agree: a pact slot pays for a cast at or below the pact level", () => {
    const c = caster(1);
    let { sheet, state } = e.play(c);
    expect(sheet.slots).toEqual([2]);
    const mm = sheet.actions.find((a) => a.name === "Magic Missile")!;
    expect(canUse(mm, state, sheet, 2).ok).toBe(true);
    push(c, actionUseEvent(mm, { slotLevel: 2 }));
    ({ sheet, state } = e.play(c));
    expect(pactRemaining(state, sheet)).toBe(1);
    expect(canUse(mm, state, sheet, 4).ok).toBe(false);
    push(c, actionUseEvent(mm, { slotLevel: 4 }));
    ({ sheet, state } = e.play(c));
    expect(pactRemaining(state, sheet)).toBe(1);
    expect(slotsRemaining(state, sheet)).toEqual([2]);
  });
});

describe("play: effects & concentration", () => {
  it("active effects feed back into the sheet and expire", () => {
    const c = character("class:fighter", 1);
    const before = engine.play(c).sheet.ac;
    push(c, { type: "combat.start" });
    push(c, { type: "effect.add", effect: "effect:haste", rounds: 1 });
    expect(engine.play(c).sheet.ac).toBe(before + 2);
    push(c, { type: "turn.start" });
    expect(engine.play(c).sheet.ac).toBe(before);
  });

  it("a new concentration effect ends the previous one", () => {
    const c = character("class:wizard", 1);
    const { sheet } = engine.play(c);
    const sleep = sheet.actions.find((a) => a.name === "Sleep")!;
    const detect = sheet.actions.find((a) => a.name === "Detect Magic")!;
    push(c, { type: "action.use", action: sleep.id, costs: sleep.costs, effects: [{ effect: "sleep", concentration: true }] });
    push(c, { type: "action.use", action: detect.id, costs: [], effects: [{ effect: "detect-magic", concentration: true }] });
    const { state } = engine.play(c);
    expect(state.effects.map((e) => e.effect)).toEqual(["detect-magic"]);
    expect(state.concentration?.source).toBe("detect-magic");
    expect(concentrationDC(9)).toBe(10);
    expect(concentrationDC(44)).toBe(22);
    expect(concentrationDC(100)).toBe(30);
  });

  it("setting HP to 0 ends Concentration the way damage to 0 does", () => {
    const c = character("class:fighter", 1);
    push(c, { type: "effect.add", effect: "effect:bless", concentration: true });
    push(c, { type: "hp.set", current: 0 });
    const { state } = engine.play(c);
    expect(state.effects).toEqual([]);
    expect(state.concentration).toBeUndefined();
  });

  it("every self effect of a Concentration action starts with it and ends with it", () => {
    const e = new Engine([
      fixturePack,
      {
        id: "test:twin",
        version: "1",
        system: "dnd5e-2024",
        name: "test",
        entities: [
          {
            id: "species:twin",
            type: "species",
            name: "Twin",
            size: "Medium",
            speed: 30,
            grants: [{ type: "action", action: { id: "twin-buff", name: "Twin Buff", activation: "action", concentration: true, applies: [{ effect: "effect:haste", target: "self" }, { effect: "effect:bless", target: "self" }] } }],
          },
        ],
      },
    ]);
    const c = character("class:fighter", 1);
    c.build = applyOps(c.build, [{ op: "setSpecies", id: "species:twin" }]);
    const buff = e.play(c).sheet.actions.find((a) => a.name === "Twin Buff")!;
    push(c, actionUseEvent(buff));
    expect(e.play(c).state.effects.map((x) => x.effect)).toEqual(["effect:haste", "effect:bless"]);
    push(c, { type: "concentration.end" });
    expect(e.play(c).state.effects).toEqual([]);
  });

  it("a concentration buff that raised max HP and ended at 0 HP leaves the sheet and HP settled", () => {
    const vigor: RulePack = {
      id: "test:vigor",
      version: "1",
      system: "dnd5e-2024",
      name: "test",
      entities: [{ id: "effect:vigor", type: "effect", name: "Vigor", grants: [{ type: "modifier", target: "hp.max", value: 10 }] }],
    };
    const e = new Engine([fixturePack, vigor]);
    const c = character("class:fighter", 1);
    const max = e.play(c).sheet.hpMax;
    push(c, { type: "effect.add", effect: "effect:vigor", concentration: true });
    push(c, { type: "hp.damage", amount: max - 4 });
    let { sheet, state } = e.play(c);
    expect(sheet.hpMax).toBe(max + 10);
    expect(hpCurrent(state, sheet)).toBe(14);
    push(c, { type: "hp.damage", amount: 20 });
    ({ sheet, state } = e.play(c));
    expect(state.effects).toEqual([]);
    expect(state.deathSaves.failure).toBe(0);
    expect(sheet.hpMax).toBe(max);
    expect(hpCurrent(state, sheet)).toBe(0);
  });
});

describe("play: damage adjustments", () => {
  const tagged = (id: string, ...tags: string[]) => ({ id, type: "effect" as const, name: id, grants: tags.map((tag) => ({ type: "tag" as const, tag })) });
  const e = new Engine([
    fixturePack,
    {
      id: "test:tags",
      version: "1",
      system: "dnd5e-2024",
      name: "test",
      entities: [tagged("effect:soaked", "vuln:fire"), tagged("effect:warded", "resist:fire"), tagged("effect:old-format", "vulnerable:cold"), tagged("effect:stone", "immune:fire")],
    },
  ]);
  const sheetWith = (...effects: string[]) => {
    const c = character("class:fighter", 1);
    for (const effect of effects) push(c, { type: "effect.add", effect });
    return e.play(c).sheet;
  };

  it("vuln:<type> doubles damage (vulnerable:<type> still works)", () => {
    expect(adjustDamage(sheetWith("effect:soaked"), 7, "fire")).toEqual({ amount: 14, rule: "vulnerable" });
    expect(adjustDamage(sheetWith("effect:old-format"), 5, "cold")).toEqual({ amount: 10, rule: "vulnerable" });
    expect(adjustDamage(sheetWith(), 7, "poison")).toEqual({ amount: 3, rule: "resist" });
  });
  it("2024: Resistance applies before Vulnerability; Immunity beats both", () => {
    expect(adjustDamage(sheetWith("effect:soaked", "effect:warded"), 7, "fire").amount).toBe(6);
    expect(adjustDamage(sheetWith("effect:soaked", "effect:warded"), 8, "fire").amount).toBe(8);
    expect(adjustDamage(sheetWith("effect:soaked", "effect:stone"), 7, "fire")).toEqual({ amount: 0, rule: "immune" });
  });
});

describe("play: undo / redo / idempotency", () => {
  it("revert toggles events", () => {
    const c = character("class:fighter", 1);
    push(c, { type: "hp.damage", amount: 5 });
    const hit = push(c, { type: "hp.damage", amount: 3 });
    expect(undoTarget(c.play)).toBe(hit.id);
    push(c, { type: "revert", target: hit.id });
    let { state } = engine.play(c);
    expect(state.damage).toBe(5);
    expect(redoTarget(c.play)).toBe(hit.id);
    push(c, { type: "revert", target: hit.id });
    ({ state } = engine.play(c));
    expect(state.damage).toBe(8);
    expect(redoTarget(c.play)).toBeUndefined();
  });

  it("duplicate events (double taps / sync echoes) apply once", () => {
    const c = character("class:fighter", 1);
    const e = push(c, { type: "hp.damage", amount: 2 });
    c.play.push({ ...e });
    expect(engine.play(c).state.damage).toBe(2);
    expect(uniqueEvents(c.play)).toEqual([e]);
  });

  it("undo / redo read duplicates the way replay does", () => {
    const c = character("class:fighter", 1);
    const a = push(c, { type: "hp.damage", amount: 2 });
    const b = push(c, { type: "hp.damage", amount: 3 });
    c.play.push({ ...a });
    expect(undoTarget(c.play)).toBe(b.id);
    const undo = push(c, { type: "revert", target: b.id });
    c.play.push({ ...undo });
    expect(engine.play(c).state.damage).toBe(2);
    expect(undoTarget(c.play)).toBe(a.id);
    expect(redoTarget(c.play)).toBe(b.id);
    expect(revertedIds(c.play)).toEqual(new Set([b.id]));
  });
});
