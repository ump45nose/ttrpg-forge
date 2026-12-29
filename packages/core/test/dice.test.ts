import { describe, expect, it } from "vitest";
import { multiplyDice, normalizeDice, parseDice, roll, seededRng, splitDice, DiceError, type Rng } from "../src";

/** Dice that come up as listed. */
const presetRng = (values: number[]): Rng => () => values.shift()!;

describe("dice", () => {
  it("parses expressions", () => {
    expect(parseDice("2d6+3")).toEqual([
      { kind: "dice", sign: 1, count: 2, sides: 6 },
      { kind: "const", sign: 1, value: 3 },
    ]);
    expect(parseDice("２ｄ６＋３")).toEqual(parseDice("2d6+3"));
    expect(parseDice("1d20－1")).toEqual(parseDice("1d20-1"));
    expect(parseDice("4d6dl1")[0]).toMatchObject({ count: 4, sides: 6, keep: { mode: "dl", n: 1 } });
    expect(parseDice("d%")[0]).toMatchObject({ count: 1, sides: 100 });
    expect(() => parseDice("2x6")).toThrow(DiceError);
    expect(() => parseDice("")).toThrow(DiceError);
  });
  it("folds constants into one after the dice", () => {
    expect(splitDice("1d8+1d6+3-1")).toMatchObject({ dice: [{ sides: 8 }, { sides: 6 }], flat: 2 });
    expect(normalizeDice("1d8+3+0")).toBe("1d8+3");
    expect(normalizeDice("2+1d6-3")).toBe("1d6-1");
    expect(normalizeDice("1d8", -1)).toBe("1d8-1");
    expect(normalizeDice("2-2")).toBe("0");
    expect(() => normalizeDice("1d6+oops")).toThrow(DiceError);
    expect(multiplyDice("1d10+2", 2)).toBe("2d10+2");
  });
  it("rolls with preset dice", () => {
    const r = roll("1d20+5", { rng: presetRng([17]) });
    expect(r.total).toBe(22);
    expect(r.natural).toBe(17);
    expect(r.crit).toBe(false);
  });
  it("advantage keeps highest, disadvantage lowest", () => {
    expect(roll("1d20+2", { advantage: true, rng: presetRng([4, 15]) }).total).toBe(17);
    expect(roll("1d20+2", { disadvantage: true, rng: presetRng([4, 15]) }).total).toBe(6);
    const both = roll("1d20", { advantage: true, disadvantage: true, rng: presetRng([9]) });
    expect(both.terms[0]).toMatchObject({ count: 1 });
  });
  it("nat 20 crit and custom crit range", () => {
    expect(roll("1d20", { rng: presetRng([20]) }).crit).toBe(true);
    expect(roll("1d20", { rng: presetRng([19]), critRange: 19 }).crit).toBe(true);
    expect(roll("1d20", { rng: presetRng([1]) }).fumble).toBe(true);
  });
  it("crit doubles dice, not modifiers", () => {
    const r = roll("1d8+3", { crit: true, rng: presetRng([5, 6]) });
    expect(r.total).toBe(14);
  });
  it("4d6 drop lowest", () => {
    const r = roll("4d6dl1", { rng: presetRng([3, 1, 6, 4]) });
    expect(r.total).toBe(13);
  });
  it("seeded rng is in range and deterministic", () => {
    const a = seededRng(42);
    const b = seededRng(42);
    for (let i = 0; i < 200; i++) {
      const x = a(20);
      expect(x).toBe(b(20));
      expect(x).toBeGreaterThanOrEqual(1);
      expect(x).toBeLessThanOrEqual(20);
    }
  });
});
