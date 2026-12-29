import { describe, expect, it } from "vitest";
import { inOrder, numbered, rollMissing, step, without, type Combatant, type Encounter } from "./order";

const c = (id: string, init: number | null, over: Partial<Combatant> = {}): Combatant => ({ id, kind: "monster", name: id, init, bonus: 0, hp: 5, max: 5, ...over });
const fight = (list: Combatant[], turn: string | null = null, round = 1): Encounter => ({ list, turn, round });

describe("encounter order", () => {
  it("sorts by initiative, then bonus, with unrolled last", () => {
    expect(inOrder([c("a", null), c("b", 12), c("d", 12, { bonus: 3 }), c("e", 20)]).map((x) => x.id)).toEqual(["e", "d", "b", "a"]);
  });

  it("starts at the top, and counts a round each time it wraps", () => {
    const list = [c("low", 3), c("high", 18)];
    let e = step(fight(list), 1);
    expect(e).toMatchObject({ turn: "high", round: 1 });
    e = step(e, 1);
    expect(e).toMatchObject({ turn: "low", round: 1 });
    e = step(e, 1);
    expect(e).toMatchObject({ turn: "high", round: 2 });
    expect(step(e, -1)).toMatchObject({ turn: "low", round: 1 });
  });

  it("does not step back before the first turn", () => {
    const e = fight([c("a", 10), c("b", 5)], "a");
    expect(step(e, -1)).toBe(e);
  });

  it("skips dead monsters but not characters at 0 HP", () => {
    const e = fight([c("a", 10), c("dead", 8, { hp: 0 }), c("pc", 5, { kind: "character", hp: 0 })], "a");
    expect(step(e, 1).turn).toBe("pc");
  });

  it("hands the turn on when its owner leaves", () => {
    const e = fight([c("a", 10), c("b", 5)], "b", 2);
    expect(without(e, new Set(["b"]))).toMatchObject({ turn: "a", round: 3 });
    expect(without(e, new Set(["a", "b"]))).toEqual({ list: [], turn: null, round: 1 });
    // nobody left standing: the fight waits to be started again
    const last = fight([c("wolf", 10, { hp: 0 }), c("pc", 5, { kind: "character" })], "pc", 2);
    expect(without(last, new Set(["pc"]))).toMatchObject({ turn: null, round: 1 });
  });

  it("numbers monsters on from those already there", () => {
    expect(numbered([], "地精", 1)).toEqual(["地精"]);
    expect(numbered([c("x", 1, { name: "地精 2" })], "地精", 2)).toEqual(["地精 3", "地精 4"]);
    expect(numbered([c("x", 1, { name: "地精" })], "地精", 1)).toEqual(["地精 2"]);
  });

  it("rolls once per group and leaves entered numbers alone", () => {
    let n = 10;
    const out = rollMissing([c("a", 7), c("b", null, { group: "g" }), c("d", null, { group: "g" }), c("e", null)], () => ++n);
    expect(out.map((x) => x.init)).toEqual([7, 11, 11, 12]);
  });
});
