import type { Engine } from "../engine";
import type { ChoiceView, Sheet, SpellcastingView } from "../derive/sheet";
import type { PackRegistry } from "../pack/registry";
import { ABILITIES, type Ability, type AbilityScores, type Build, type SpellEntity } from "../schema/types";
import type { ChoiceCandidate } from "./choices";
import { applyOps } from "./mutations";

/**
 * Fill every open choice with the first valid candidates, repeating until nothing is left to pick
 * (picks can open new choices: subclass, feat sub-choices...). Used for example characters and to smoke-test whole classes.
 */
export function autofill(engine: Engine, build: Build, prefer: Record<string, string[]> = {}): Build {
  let b = build;
  for (let round = 0; round < 40; round++) {
    const sheet = engine.evaluate(b).sheet;
    const open = sheet.choices.filter((c) => c.remaining > 0);
    if (!open.length) return b;
    let progressed = false;
    for (const ch of open) {
      const selected = prefer[ch.path] ?? firstValid(engine, sheet, ch);
      if (!selected.length) continue;
      b = applyOps(b, [{ op: "setChoice", path: ch.path, selected }]);
      progressed = true;
    }
    if (!progressed) return b;
  }
  return b;
}

/** `build` with a character's big decisions made (abilities, species, background, class, level) and the rest auto-filled. */
export function quickBuild(engine: Engine, build: Build, d: { abilities: AbilityScores; speciesId?: string; backgroundId?: string; classId: string; level: number; choices?: Record<string, string[]> }): Build {
  const b = applyOps(build, [
    { op: "setAbilities", method: "standard", scores: d.abilities },
    ...(d.speciesId ? [{ op: "setSpecies" as const, id: d.speciesId }] : []),
    ...(d.backgroundId ? [{ op: "setBackground" as const, id: d.backgroundId }] : []),
    { op: "setClass", id: d.classId },
    { op: "setLevel", level: d.level },
  ]);
  return autofill(engine, b, d.choices);
}

function firstValid(engine: Engine, sheet: Sheet, ch: ChoiceView): string[] {
  const from = ch.choice.from;
  if (from.kind === "ability") {
    const pattern = from.patterns[0] ?? [];
    const cap = from.cap ?? 20;
    const out: string[] = [];
    const pool = [...from.abilities].sort((a, b) => sheet.abilities[a].score - sheet.abilities[b].score);
    for (const amt of pattern) {
      const a = pool.find((x) => !out.some((o) => o.startsWith(`${x}:`)) && sheet.abilities[x].score + amt <= cap);
      if (a) out.push(`${a}:${amt}`);
    }
    return out;
  }
  const kept = ch.selected;
  const fresh = engine
    .options(sheet, ch.path)
    .filter((c) => c.valid && !c.selected)
    .map((c) => c.id);
  return [...kept, ...fresh.slice(0, ch.count - kept.length)];
}


/** Spells a class can prepare: its whole list (cleric), or what's in the spellbook (wizard). */
export function preparable(reg: PackRegistry, sheet: Sheet, sc: SpellcastingView): SpellEntity[] {
  if (sc.mode === "prepared") return reg.all("spell").filter((s) => s.level > 0 && s.level <= sc.maxSpellLevel && s.tags?.includes(sc.list));
  const known = sheet.spells.filter((s) => s.classId === sc.classId && s.level > 0 && s.known && !s.path.includes("/prepared="));
  return [...new Set(known.map((s) => s.spellId))].map((id) => reg.getOf("spell", id)).filter((s) => !!s);
}

/**
 * "Finish it for me": everything the player left open, picked to suit the class. Their own picks stay.
 * Returns the build unchanged while it has no class.
 */
export function completeBuild(engine: Engine, build: Build): Build {
  const { reg } = engine;
  const cls = reg.getOf("class", build.levels[0]?.classId);
  if (!cls) return build;
  const main = cls.primaryAbility[0];
  let b = build;
  if (!b.backgroundId) {
    const raises = (a: Ability) => (e: { grants?: readonly { type: string }[] }) => JSON.stringify(e.grants ?? []).includes(`"${a}"`);
    const all = reg.all("background");
    b = applyOps(b, [{ op: "setBackground", id: ((main && all.find(raises(main))) ?? all[0])?.id }]);
  }
  if (!b.speciesId) b = applyOps(b, [{ op: "setSpecies", id: (reg.getOf("species", "species:human") ?? reg.all("species")[0])?.id }]);
  // one choice at a time: a pick changes what suits the next (skills already known, scores at 20, spells already learned)
  let { sheet } = engine.evaluate(b);
  for (let i = 0; i < 500; i++) {
    const open = sheet.choices.filter((c) => c.remaining > 0).sort((x, y) => Number(isMastery(x)) - Number(isMastery(y)));
    let next: Build | undefined;
    for (const ch of open) {
      const selected = suited(engine, sheet, ch);
      if (selected.length <= ch.selected.length) continue;
      next = applyOps(b, [{ op: "setChoice", path: ch.path, selected }]);
      break;
    }
    if (!next) break;
    b = next;
    sheet = engine.evaluate(b).sheet;
  }

  for (const sc of sheet.spellcasting) {
    if (sc.mode === "known" || !sc.preparedMax) continue;
    const always = new Set(sheet.spells.filter((s) => s.classId === sc.classId && s.alwaysPrepared).map((s) => s.spellId));
    const kept = b.prepared[sc.classId] ?? [];
    const open = sc.preparedMax - kept.filter((id) => !always.has(id)).length;
    if (open <= 0) continue;
    const fresh = byLevelInTurn(preparable(reg, sheet, sc).filter((s) => !always.has(s.id) && !kept.includes(s.id)));
    b = applyOps(b, [{ op: "setPrepared", classId: sc.classId, spells: [...kept, ...fresh.slice(0, open).map((s) => s.id)] }]);
  }
  return b;
}

/** One spell of each level in turn, highest first, so a short list covers every slot level. */
function byLevelInTurn(spells: SpellEntity[]): SpellEntity[] {
  const levels = [...new Set(spells.map((s) => s.level))].sort((a, b) => b - a).map((l) => spells.filter((s) => s.level === l));
  return Array.from({ length: Math.max(0, ...levels.map((l) => l.length)) }, (_, i) => levels.flatMap((l) => l[i] ?? [])).flat();
}

/** Cantrips few other classes get come first (Eldritch Blast); then whichever spell level the character knows least of. */
function spellsInTurn(reg: PackRegistry, sheet: Sheet, open: ChoiceCandidate[]): ChoiceCandidate[] {
  const lists = new Set(reg.all("class").map((c) => c.id.slice("class:".length)));
  const spell = (c: ChoiceCandidate) => reg.getOf("spell", c.id);
  const shared = (c: ChoiceCandidate) => spell(c)?.tags?.filter((x) => lists.has(x)).length ?? 0;
  const known = new Map<number, number>();
  for (const s of sheet.spells) known.set(s.level, (known.get(s.level) ?? 0) + 1);
  const left = open.filter((c) => spell(c)?.level !== 0);
  const out = open.filter((c) => spell(c)?.level === 0).sort((a, b) => shared(a) - shared(b));
  while (left.length) {
    const count = (c: ChoiceCandidate) => known.get(spell(c)?.level ?? 0) ?? 0;
    const next = left.reduce((a, b) => (count(b) < count(a) ? b : a));
    left.splice(left.indexOf(next), 1);
    known.set(spell(next)?.level ?? 0, count(next) + 1);
    out.push(next);
  }
  return out;
}

/** Feats that suit anyone asked to pick a general feat or a fighting style: a better main ability, a better AC. */
const GOOD_FEATS = ["feat:ability-score-improvement", "feat:defense"];

const isMastery = (ch: ChoiceView) => ch.choice.from.kind === "proficiency" && ch.choice.from.profKind === "mastery";

/** Like {@link firstValid}, but choices with a clearly better answer for the class get that one. */
function suited(engine: Engine, sheet: Sheet, ch: ChoiceView): string[] {
  const from = ch.choice.from;
  const cls = engine.reg.getOf("class", sheet.classes[0]?.id);
  const order = [...new Set<Ability>([...(cls?.primaryAbility ?? []), "con", "dex", "wis", ...ABILITIES])];
  if (from.kind === "ability") {
    const kept = ch.selected.map((s) => s.split(":") as [Ability, string]);
    // the first distribution that contains what is already chosen
    for (const pattern of from.patterns) {
      const left = [...pattern].sort((a, b) => b - a);
      if (!kept.every(([, n]) => left.includes(Number(n)) && left.splice(left.indexOf(Number(n)), 1))) continue;
      const pool = order.filter((a) => from.abilities.includes(a) && !kept.some(([k]) => k === a));
      const out = [...ch.selected];
      for (const n of left) {
        const i = pool.findIndex((a) => sheet.abilities[a].score + n <= (from.cap ?? 20));
        if (i >= 0) out.push(`${pool.splice(i, 1)[0]}:${n}`);
      }
      return out;
    }
    return [];
  }
  const open = engine.options(sheet, ch.path).filter((c) => c.valid && !c.selected);
  let ranked = open;
  if (from.kind === "options") {
    // "which ability do you cast with?"
    const best = order.find((a) => open.some((c) => c.id === a));
    if (best) ranked = open.filter((c) => c.id === best);
  } else if (from.kind === "proficiency" && from.profKind === "skill") {
    ranked = [...open].sort((a, b) => (sheet.skills[b.id]?.value ?? 0) - (sheet.skills[a.id]?.value ?? 0));
  } else if (from.kind === "proficiency" && from.profKind === "mastery") {
    // what is carried, best weapon first
    const worth = (id: string) => {
      if (!sheet.items.some((i) => i.item === id)) return 0;
      const item = engine.reg.getOf("item", id);
      return item?.weapon?.category === "martial" ? 2 : 1;
    };
    ranked = [...open].sort((a, b) => worth(b.id) - worth(a.id));
  } else if (from.kind === "entity" && from.entityType === "spell") {
    ranked = spellsInTurn(engine.reg, sheet, open);
  } else if (from.kind === "entity" && from.entityType === "feat") {
    const best = GOOD_FEATS.flatMap((id) => open.find((c) => c.id === id) ?? []);
    ranked = [...best, ...open.filter((c) => !best.includes(c))];
  }
  return [...ch.selected, ...ranked.map((c) => c.id).slice(0, ch.count - ch.selected.length)];
}
