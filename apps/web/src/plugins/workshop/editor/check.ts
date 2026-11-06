import { checkPack, DND5E_2024, type Entity, type Grant, type PackReport, type RulePack } from "@forge/core";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Keys parsing dropped (the schemas ignore fields they don't know, e.g. a misspelt one), as paths. */
export function ignoredKeys(input: unknown, output: unknown, path = ""): string[] {
  if (Array.isArray(input)) return Array.isArray(output) ? input.flatMap((v, i) => ignoredKeys(v, output[i], `${path}[${i}]`)) : [];
  if (!isRecord(input) || !isRecord(output)) return [];
  return Object.keys(input).flatMap((k) => {
    const at = path ? `${path}.${k}` : k;
    return k in output ? ignoredKeys(input[k], output[k], at) : [at];
  });
}

export interface EmptyRef {
  where: string;
  type: Grant["type"];
}

/** Grants still pointing at nothing (a spell or item not picked yet): the pack check skips empty ids. */
export function emptyRefs(e: Entity): EmptyRef[] {
  const out: EmptyRef[] = [];
  const walk = (where: string, list: Grant[] | undefined) => {
    for (const g of list ?? []) {
      const empty =
        (g.type === "spell" && !g.spell) ||
        (g.type === "item" && !g.item) ||
        (g.type === "grant" && !g.entity) ||
        (g.type === "proficiency" && !g.key) ||
        (g.type === "modifier" && !g.target) ||
        (g.type === "tag" && !g.tag) ||
        (g.type === "dice" && !g.dice.trim());
      if (empty) out.push({ where, type: g.type });
      if (g.type === "feature") walk(`${where} › ${g.id}`, g.grants);
      if (g.type === "choice" && g.from.kind === "options") for (const o of g.from.options) walk(`${where} › ${g.id}/${o.id}`, o.grants);
    }
  };
  walk(e.id, e.grants);
  if (e.type === "class") {
    walk(`${e.id} starting`, e.starting);
    walk(`${e.id} multiclass`, e.multiclass);
  }
  if (e.type === "class" || e.type === "subclass") for (const [lvl, list] of Object.entries(e.levels)) walk(`${e.id}@${lvl}`, list);
  return out;
}

export interface SaveCheck {
  /** Must be fixed before saving: formulas that don't parse, missing references, builds that crash. */
  errors: string[];
  /** Saved anyway: e.g. a sample character using the content doesn't come out clean. */
  warnings: string[];
  empty: EmptyRef[];
}

const check = (pack: RulePack, packs: readonly RulePack[]): PackReport => {
  try {
    return checkPack(pack, [...packs]);
  } catch (e) {
    return { ok: false, errors: [(e as Error).message], warnings: [], smoke: [] };
  }
};

/** Checks one entity as part of `packs` (the loaded ones, plus the pack it is saved into). */
export function checkEntity(e: Entity, packs: readonly RulePack[]): SaveCheck {
  const r = check({ id: "workshop:check", version: "0", system: packs[0]?.system ?? DND5E_2024.id, name: "check", entities: [e] }, packs);
  return { errors: r.errors, warnings: r.warnings, empty: emptyRefs(e) };
}

/** Checks an edited user pack; problems it already had before this edit only warn, so they can't lock it. */
export function checkUserPack(draft: RulePack, stored: RulePack, packs: readonly RulePack[]): SaveCheck {
  const now = check(draft, packs);
  const before = new Set(now.errors.length ? check(stored, packs).errors : []);
  const old = new Map(stored.entities.map((x) => [x.id, JSON.stringify(x)]));
  return {
    errors: now.errors.filter((x) => !before.has(x)),
    warnings: [...now.errors.filter((x) => before.has(x)), ...now.warnings],
    empty: draft.entities.filter((x) => old.get(x.id) !== JSON.stringify(x)).flatMap(emptyRefs),
  };
}
