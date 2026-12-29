import type { PackRegistry } from "../pack/registry";
import { ABILITIES, type Ability, type AbilityScores, type Build } from "../schema/types";
import { emptyBuild, type BuildOp } from "./mutations";

/** The highest values on the class's primary abilities, then on what keeps anyone alive: Constitution, Dexterity, Wisdom. */
export function arrangeAbilities(values: readonly number[], primary: readonly Ability[] = []): AbilityScores {
  const sorted = [...values].sort((a, b) => b - a);
  const order = new Set<Ability>([...primary, "con", "dex", "wis", ...ABILITIES]);
  return Object.fromEntries([...order].map((a, i) => [a, sorted[i] ?? 10])) as AbilityScores;
}

/**
 * Picking a class. Ability scores the player hasn't arranged yet move to suit it:
 * a wizard shouldn't start with the untouched array's Strength 15 and Intelligence 12.
 */
export function pickClassOps(reg: PackRegistry, build: Build, id: string): BuildOp[] {
  const ops: BuildOp[] = [{ op: "setClass", id }];
  if (build.abilityMethod !== "standard") return ops;
  const suited = (classId: string | undefined) => arrangeAbilities(reg.system.standardArray, reg.getOf("class", classId)?.primaryAbility);
  const same = (a: AbilityScores) => ABILITIES.every((x) => a[x] === build.baseAbilities[x]);
  const untouched = same(emptyBuild().baseAbilities) || same(suited(build.levels[0]?.classId));
  return untouched ? [...ops, { op: "setAbilities", scores: suited(id) }] : ops;
}
