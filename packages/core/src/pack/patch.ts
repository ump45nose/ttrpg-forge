import type { Entity, EntityPatch, Grant, GrantEdits, GrantMatcher } from "../schema/types";

/** The identifying fields of a grant, used by patch matchers. */
function grantKeys(g: Grant): { id?: string; key?: string; target?: string } {
  switch (g.type) {
    case "feature":
    case "choice":
    case "resource":
      return { id: g.id };
    case "action":
      return { id: g.action.id };
    case "spell":
      return { id: g.spell };
    case "item":
      return { id: g.item };
    case "grant":
      return { id: g.entity };
    case "tag":
      return { id: g.tag };
    case "spellcasting":
      return { id: g.classId };
    case "proficiency":
      return { key: g.key };
    case "modifier":
      return { target: g.target };
    case "dice":
      return { target: g.on.join(",") };
  }
}

export function grantMatches(g: Grant, m: GrantMatcher): boolean {
  if (m.type && g.type !== m.type) return false;
  const k = grantKeys(g);
  if (m.id !== undefined && k.id !== m.id) return false;
  if (m.key !== undefined && k.key !== m.key) return false;
  if (m.target !== undefined && k.target !== m.target) return false;
  return m.type !== undefined || m.id !== undefined || m.key !== undefined || m.target !== undefined;
}

function editGrants(list: Grant[] | undefined, edits: GrantEdits | undefined): Grant[] | undefined {
  if (!edits) return list;
  const kept = (list ?? []).filter((g) => !(edits.remove ?? []).some((m) => grantMatches(g, m)));
  return [...kept, ...(edits.add ?? [])];
}

function withSet(e: Entity, p: EntityPatch): Entity {
  // id and type are structural and can't be changed by a patch
  const { id: _id, type: _type, ...set } = p.set ?? {};
  return { ...e, ...set } as Entity;
}

/** Returns a patched copy; never mutates the pack's entity. */
export function applyPatch(e: Entity, p: EntityPatch): Entity {
  let out = withSet(e, p);
  if (p.grants) out = { ...out, grants: editGrants(out.grants, p.grants) };
  if (p.starting && out.type === "class") out = { ...out, starting: editGrants(out.starting, p.starting) ?? [] };
  if (p.levels && (out.type === "class" || out.type === "subclass")) {
    const levels = { ...out.levels };
    for (const [lv, edits] of Object.entries(p.levels)) levels[lv] = editGrants(levels[lv], edits) ?? [];
    out = { ...out, levels };
  }
  return out;
}

/** The removals of `p` that match no grant of `e`: "class:x@3 remove {"type":"feature","id":"y"}". */
export function unmatchedRemovals(e: Entity, p: EntityPatch): string[] {
  const t = withSet(e, p);
  const out: string[] = [];
  const check = (where: string, list: Grant[] | undefined, edits: GrantEdits | undefined) => {
    for (const m of edits?.remove ?? []) if (!list?.some((g) => grantMatches(g, m))) out.push(`${where} remove ${JSON.stringify(m)}`);
  };
  check(p.target, t.grants, p.grants);
  check(`${p.target} starting`, t.type === "class" ? t.starting : undefined, p.starting);
  for (const [lv, edits] of Object.entries(p.levels ?? {})) check(`${p.target}@${lv}`, t.type === "class" || t.type === "subclass" ? t.levels[lv] : undefined, edits);
  return out;
}
