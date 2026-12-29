/** One line of the initiative order. A character's HP and AC live on its sheet; a monster's live here. */
export interface Combatant {
  id: string;
  kind: "character" | "monster";
  characterId?: string;
  name: string;
  init: number | null;
  /** Added to the monster's initiative roll; also breaks ties. */
  bonus: number;
  /** Monsters added together roll initiative once. */
  group?: string;
  hp: number;
  max: number;
  ac?: number;
  note?: string;
}

export interface Encounter {
  list: Combatant[];
  /** Whose turn it is; null before the fight starts. */
  turn: string | null;
  round: number;
}

export const EMPTY: Encounter = { list: [], turn: null, round: 1 };

const isOut = (c: Combatant) => c.kind === "monster" && c.hp <= 0;

/** Highest initiative first, ties by bonus, not rolled yet last. */
export const inOrder = (list: Combatant[]) => [...list].sort((a, b) => (b.init ?? -1000) - (a.init ?? -1000) || b.bonus - a.bonus);

/** The next (1) or previous (-1) turn. Monsters at 0 HP are passed over; characters at 0 still roll death saves. */
export function step(e: Encounter, dir: 1 | -1): Encounter {
  const order = inOrder(e.list);
  const at = order.findIndex((c) => c.id === e.turn);
  if (at < 0) {
    const first = order.find((c) => !isOut(c));
    return first ? { ...e, turn: first.id, round: 1 } : e;
  }
  let round = e.round;
  for (let i = 1; i <= order.length; i++) {
    const k = at + dir * i;
    const c = order[(k + order.length) % order.length]!;
    if (k === order.length || k === -1) round += dir;
    if (round < 1) return e;
    if (!isOut(c)) return { ...e, turn: c.id, round };
  }
  return e;
}

/** Takes combatants out; if it was their turn, the next one still standing gets it. */
export function without(e: Encounter, gone: ReadonlySet<string>): Encounter {
  if (!e.list.some((c) => gone.has(c.id))) return e;
  const list = e.list.filter((c) => !gone.has(c.id));
  if (!e.turn || !gone.has(e.turn)) return { ...e, list };
  const order = inOrder(e.list);
  const at = order.findIndex((c) => c.id === e.turn);
  const heir = [...order.slice(at + 1), ...order.slice(0, at)].find((c) => !gone.has(c.id) && !isOut(c));
  if (!heir) return { list, turn: null, round: 1 };
  return { list, turn: heir.id, round: e.round + (order.indexOf(heir) < at ? 1 : 0) };
}

/** Names for `count` new monsters: 地精 1, 地精 2... carrying on from the ones already there. */
export function numbered(list: Combatant[], name: string, count: number): string[] {
  const used = list.flatMap((c) => (c.name === name ? [1] : c.name.startsWith(`${name} `) ? [Number(c.name.slice(name.length + 1)) || 0] : []));
  if (count === 1 && !used.length) return [name];
  const from = Math.max(0, ...used);
  return Array.from({ length: count }, (_, i) => `${name} ${from + i + 1}`);
}

/** Initiative for everyone still without one; `roll` gives the total for a combatant. */
export function rollMissing(list: Combatant[], roll: (c: Combatant) => number): Combatant[] {
  const groups = new Map<string, number>();
  for (const c of list) if (c.group && c.init !== null) groups.set(c.group, c.init);
  return list.map((c) => {
    if (c.init !== null) return c;
    const init = groups.get(c.group ?? "") ?? roll(c);
    if (c.group) groups.set(c.group, init);
    return { ...c, init };
  });
}
