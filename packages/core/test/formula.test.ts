import { describe, expect, it } from "vitest";
import { evaluate, parseFormula, resolveTemplate, FormulaError, type FormulaNode } from "../src";

/** All `@refs` a formula reads, from its parse tree. */
function formulaRefs(formula: string): string[] {
  const out = new Set<string>();
  const walk = (n: FormulaNode) => {
    if (n.k === "ref") out.add(n.path);
    else if (n.k === "un") walk(n.a);
    else if (n.k === "bin") (walk(n.a), walk(n.b));
    else if (n.k === "tern") (walk(n.c), walk(n.a), walk(n.b));
    else if (n.k === "call") n.args.forEach(walk);
  };
  walk(parseFormula(formula));
  return [...out];
}

const vars: Record<string, number> = { "ability.dex.mod": 3, prof: 2, "class.cleric.level": 5, "skill.sleight-of-hand": 7, "equipped.armor": 0 };
const r = (p: string) => vars[p];

describe("formula", () => {
  it("arithmetic & precedence", () => {
    expect(evaluate("10 + @ability.dex.mod * 2", r)).toBe(16);
    expect(evaluate("(10 + @ability.dex.mod) * 2", r)).toBe(26);
    expect(evaluate("-@prof + 1", r)).toBe(-1);
    expect(evaluate("7 / 2", r)).toBe(3.5);
    expect(evaluate("floor(7 / 2)", r)).toBe(3);
  });
  it("booleans, comparisons, ternary", () => {
    expect(evaluate("!@equipped.armor && @ability.dex.mod >= 3", r)).toBe(1);
    expect(evaluate("@class.cleric.level >= 6 ? 3 : 2", r)).toBe(2);
    expect(evaluate("if(@prof == 2, 10, 20)", r)).toBe(10);
  });
  it("hyphenated refs vs minus", () => {
    expect(evaluate("@skill.sleight-of-hand", r)).toBe(7);
    expect(evaluate("@prof-1", r)).toBe(1);
  });
  it("table()", () => {
    expect(evaluate("table(@class.cleric.level, 4,5,6,7,9,10)", r)).toBe(9);
    expect(evaluate("table(99, 1,2,3)", r)).toBe(3);
    expect(evaluate("table(0, 1,2,3)", r)).toBe(1);
  });
  it("errors", () => {
    expect(() => evaluate("@nope", r)).toThrow(FormulaError);
    expect(evaluate("@nope + 1", r, { onUnknown: () => 0 })).toBe(1);
    expect(() => evaluate("1 +", r)).toThrow(FormulaError);
    expect(() => evaluate("evil(1)", r)).toThrow(/Unknown function/);
    expect(() => evaluate("constructor(1)", r)).toThrow(/Unknown function/);
  });
  it("function arity is checked when parsing", () => {
    for (const f of ["if(1, 2)", "clamp(5)", "min()", "max()", "floor(1, 2)", "round(1.5, 1)", "abs()", "table(1)"]) expect(() => evaluate(f, r), f).toThrow(FormulaError);
    expect(() => evaluate("clamp(5)", r)).toThrow(/clamp\(\) takes 3 arguments, got 1/);
    expect(() => evaluate("table(1)", r)).toThrow(/table\(\) takes at least 2 arguments, got 1/);
    expect(() => parseFormula("if(@prof)")).toThrow(FormulaError);
    expect(evaluate("min(4) + max(1, 2, 3) + clamp(9, 1, 5) + table(2, 7, 8) + if(0, 1, 2)", r)).toBe(4 + 3 + 5 + 8 + 2);
  });
  it("refs & templates", () => {
    expect(formulaRefs("max(@a.b, @c) + @a.b").sort()).toEqual(["a.b", "c"]);
    expect(resolveTemplate("1d8 + @ability.dex.mod", r)).toBe("1d8 + 3");
    expect(resolveTemplate("[[@prof * 2]]d6", r)).toBe("4d6");
    expect(resolveTemplate("1d4 + @neg", (p) => (p === "neg" ? -1 : undefined))).toBe("1d4 - 1");
  });
});
