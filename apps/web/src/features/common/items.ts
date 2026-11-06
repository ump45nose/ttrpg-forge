import type { ItemEntity } from "@forge/core";

/** Armor, weapons, and magic items whose mechanics only work while equipped. */
export const equippable = (e: ItemEntity | undefined) => !!(e?.armor || e?.weapon || e?.grants?.length);

/** Armor is worn (穿戴); weapons and other gear are equipped (装备). */
export const equipWord = (e: ItemEntity | undefined, state: "do" | "done" | "undo") =>
  (e?.armor ? { do: "inventory.equip", done: "inventory.equipped", undo: "inventory.unequip" } : { do: "inventory.wield", done: "inventory.wielded", undo: "inventory.unwield" })[state];

/** Stat summary of an item: AC, weapon damage, what using it does. */
export function itemStat(e: ItemEntity | undefined, words: { damage: (type: string) => string; usable: string }): string | undefined {
  if (!e) return undefined;
  if (e.armor) return e.armor.category === "shield" ? `AC +${e.armor.ac}` : `AC ${e.armor.ac}${e.armor.category === "light" ? " + Dex" : e.armor.category === "medium" ? ` + Dex (${e.armor.dexCap ?? 2})` : ""}`;
  if (e.weapon) return `${e.weapon.damage} ${words.damage(e.weapon.damageType)}${e.weapon.range ? ` · ${e.weapon.range}` : ""}`;
  const u = e.use;
  if (u?.heal) return `♥ ${u.heal.dice}`;
  if (u?.damage?.length) return u.damage.map((d) => `${d.dice} ${words.damage(d.type)}`).join(" + ");
  if (u) return words.usable;
  return undefined;
}
