import type { Ability, BackgroundEntity, ChoiceGrant, ChoiceSource, Entity, FeatureGrant, Grant, ItemEntity, LocalizedText, ModifierGrant, SpeciesEntity, SpellGrant } from "@forge/core";
import { ulid } from "ulid";
import { en } from "../../../locales/en";
import { zh } from "../../../locales/zh";

/**
 * Form <-> entity conversion for the structured homebrew editor. Anything the
 * form doesn't understand is kept in `extra` and written back untouched, so
 * cloning official content and editing it never loses mechanics.
 */

export const L = (s: string): LocalizedText => ({ en: s, zh: s });
/** Unnamed drafts are stored as "?" (names are required by the schema); show them as empty. */
export const plain = (t: LocalizedText | undefined, locale: "en" | "zh") => {
  const s = t === undefined ? "" : typeof t === "string" ? t : (t[locale] ?? t.en);
  return s === "?" ? "" : s;
};

/**
 * `prev` with this language's text replaced; other languages keep their own. Text that has
 * no separate translation yet (one string for every language) stays one string, so new
 * homebrew reads the same in both languages. Empty clears it unless a translation remains.
 */
export function setL(prev: LocalizedText | undefined, locale: "en" | "zh", value: string): LocalizedText | undefined {
  const translated = typeof prev === "object" && Object.entries(prev).some(([k, v]) => k !== locale && !!v && v !== "?" && v !== prev[locale]);
  return translated ? { ...prev, [locale]: value } : value ? L(value) : undefined;
}

/** The original text (possibly bilingual) while the field is untouched; otherwise `setL`. */
export const keepL = (prev: LocalizedText | undefined, locale: "en" | "zh", value: string): LocalizedText | undefined =>
  prev !== undefined && plain(prev, locale) === value ? prev : setL(prev, locale, value);

/** A number field's text: empty clears it (undefined), a number is rounded into min–max, anything else is ignored (null). */
export function numInput(text: string, min: number, max: number): number | undefined | null {
  const v = text.trim();
  if (!v) return undefined;
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
}

/** A standard array typed as "15, 14, 13…": empty clears it (undefined); anything but 6 whole scores from 1 to 30 is null. */
export function parseStandardArray(text: string): number[] | undefined | null {
  const parts = text.split(/[,，\s]+/).filter(Boolean);
  if (!parts.length) return undefined;
  const arr = parts.map(Number);
  return arr.length === 6 && arr.every((n) => Number.isInteger(n) && n >= 1 && n <= 30) ? arr : null;
}

/** Each hyphen is followed by a letter so ids work inside formula refs (@class.local-h….level). */
const fresh = () => `h${ulid().toLowerCase().slice(-9)}`;
export const newLocalId = (type: string) => `${type}:local-${fresh()}`;
/** Id for a part of an entity (trait, feature, resource, choice...). */
export const localId = (prefix: string) => `${prefix}-${fresh()}`;

export interface Kit {
  item: string;
  qty: number;
  equipped?: boolean;
}

/** Starting equipment as the forms edit it: option A's items (and gold), or option B's gold. */
export interface KitForm {
  kit: Kit[];
  kitGold: number;
  /** Gold offered instead of the kit. */
  altGold: number;
}

/** The "equipment" choice the forms can edit (A: only items, B: only gold, then only "custom"); undefined for anything else, which is kept as is. */
export function parseKit(g: Grant): KitForm | undefined {
  if (g.type !== "choice" || g.id !== "equipment" || g.from.kind !== "options") return undefined;
  const [a, b, ...rest] = g.from.options;
  const gold = b?.grants[0];
  if (!a || b?.grants.length !== 1 || gold?.type !== "item" || gold.item !== "item:gp" || a.grants.some((x) => x.type !== "item") || rest.some((o) => o.id !== "custom")) return undefined;
  const out: KitForm = { kit: [], kitGold: 0, altGold: gold.qty ?? 1 };
  for (const it of a.grants) {
    if (it.type !== "item") continue;
    if (it.item === "item:gp") out.kitGold += it.qty ?? 1;
    else out.kit.push({ item: it.item, qty: it.qty ?? 1, ...(it.equipped ? { equipped: true } : {}) });
  }
  return out;
}

const kitKey = (k: KitForm) => JSON.stringify([k.kit.map((x) => [x.item, x.qty, !!x.equipped]), k.kitGold, k.altGold]);

/** The kit as an "equipment" choice. `base` is the choice it was read from: kept as is while the kit is unchanged, otherwise its option ids and names carry over. */
export function kitGrant(k: KitForm, base?: Grant): Grant {
  const old = base && parseKit(base);
  const prev = old && base?.type === "choice" ? base : undefined;
  if (old && prev && kitKey(old) === kitKey(k)) return prev;
  const [a, b, ...rest] = prev?.from.kind === "options" ? prev.from.options : [];
  const items: Grant[] = [...k.kit.map((x): Grant => ({ type: "item", item: x.item, qty: x.qty, ...(x.equipped ? { equipped: true } : {}) })), ...(k.kitGold ? [{ type: "item", item: "item:gp", qty: k.kitGold } as Grant] : [])];
  return {
    ...prev,
    type: "choice",
    id: "equipment",
    name: prev?.name ?? { en: "Starting Equipment", zh: "起始装备" },
    count: 1,
    from: {
      kind: "options",
      options: [
        { ...a, id: a?.id ?? "a", name: a?.name ?? { en: "Kit", zh: "装备包" }, grants: items },
        { ...b, id: b?.id ?? "b", name: b && old?.altGold === k.altGold ? b.name : { en: `${k.altGold} GP`, zh: `${k.altGold} 金币` }, grants: [{ type: "item", item: "item:gp", qty: k.altGold }] },
        ...(rest.length ? rest : [{ id: "custom", name: { en: "Custom", zh: "自定义" }, text: { en: "Assemble your own gear under Equipment & Inventory.", zh: "在「装备与背包」中自行添加。" }, grants: [] }]),
      ],
    },
  };
}

export interface BackgroundForm extends KitForm {
  id: string;
  name: string;
  summary: string;
  text: string;
  abilities: Ability[];
  feat: string;
  skills: string[];
  tools: string[];
  extra: Grant[];
  accent?: string;
}

/** An equipment choice the kit fields can't model: it's kept in `extra`, and the form offers no second one. */
export const hasOtherKit = (f: BackgroundForm) => f.extra.some((g) => g.type === "choice" && g.id === "equipment");

type AbilityChoice = ChoiceGrant & { from: Extract<ChoiceSource, { kind: "ability" }> };
const isAbilityChoice = (g: Grant): g is AbilityChoice => g.type === "choice" && g.from.kind === "ability";

export function backgroundToForm(e: BackgroundEntity | undefined, locale: "en" | "zh"): BackgroundForm {
  const f: BackgroundForm = { id: e?.id ?? newLocalId("background"), name: plain(e?.name, locale), summary: plain(e?.summary, locale), text: plain(e?.text, locale), abilities: [], feat: "", skills: [], tools: [], kit: [], kitGold: 0, altGold: e ? 0 : 50, extra: [], accent: e?.accent };
  const ability = e?.grants?.find(isAbilityChoice);
  const kit = e?.grants?.find((g) => parseKit(g));
  for (const g of e?.grants ?? []) {
    if (g === ability) f.abilities = [...ability.from.abilities];
    else if (g.type === "grant" && g.entity.startsWith("feat:") && !f.feat) f.feat = g.entity;
    else if (g.type === "proficiency" && g.kind === "skill" && !g.level) f.skills.push(g.key);
    else if (g.type === "proficiency" && g.kind === "tool" && !g.level) f.tools.push(g.key);
    else if (g === kit) Object.assign(f, parseKit(g));
    else f.extra.push(g);
  }
  return f;
}

/** `base` is the entity the form was read from: what the form didn't change (other language, tags, choice ids and names) is kept. */
export function formToBackground(f: BackgroundForm, base?: BackgroundEntity, locale: "en" | "zh" = "zh"): BackgroundEntity {
  const grants: Grant[] = [];
  const ability = base?.grants?.find(isAbilityChoice);
  if (f.abilities.length)
    grants.push(
      ability
        ? { ...ability, from: { ...ability.from, abilities: f.abilities } }
        : {
            type: "choice",
            id: "ability",
            name: { en: "Ability Scores", zh: "属性值" },
            text: { en: "Increase one score by 2 and another by 1, or three scores by 1 (max 20).", zh: "一项属性 +2、另一项 +1，或三项各 +1（上限 20）。" },
            count: 1,
            from: { kind: "ability", abilities: f.abilities, patterns: [[2, 1], [1, 1, 1]], cap: 20 },
          },
    );
  if (f.feat) grants.push({ type: "grant", entity: f.feat });
  for (const key of f.skills) grants.push({ type: "proficiency", kind: "skill", key });
  for (const key of f.tools) grants.push({ type: "proficiency", kind: "tool", key });
  if ((f.kit.length || f.kitGold || f.altGold) && !hasOtherKit(f)) grants.push(kitGrant(f, base?.grants?.find((g) => parseKit(g))));
  grants.push(...f.extra);
  return {
    ...base,
    id: f.id,
    type: "background",
    name: keepL(base?.name, locale, f.name) ?? L("?"),
    summary: keepL(base?.summary, locale, f.summary),
    text: keepL(base?.text, locale, f.text),
    accent: f.accent,
    tags: base ? base.tags : ["homebrew"],
    grants,
  };
}

export interface Trait {
  /** The feature's id: an official trait keeps its id, tags and other-language text when edited. */
  id: string;
  name: string;
  text: string;
}

export interface SpeciesForm {
  id: string;
  name: string;
  summary: string;
  text: string;
  sizes: ("small" | "medium" | "large")[];
  speed: number;
  darkvision: number;
  skills: string[];
  resist: string[];
  spells: string[];
  traits: Trait[];
  extra: Grant[];
  accent?: string;
}

const SIZE_NAMES = { small: ["Small", "小型"], medium: ["Medium", "中型"], large: ["Large", "大型"] } as const;
const sizesOf = (size: LocalizedText | undefined) => {
  const text = (typeof size === "object" ? size.en : (size ?? "Medium")).toLowerCase();
  return (["small", "medium", "large"] as const).filter((s) => text.includes(s));
};

const isDarkvision = (g: Grant): g is ModifierGrant => g.type === "modifier" && g.target === "sense.darkvision" && typeof g.value === "number";
const isInnateSpell = (g: Grant): g is SpellGrant => g.type === "spell" && !g.minLevel && !g.free;
const isTrait = (g: Grant): g is FeatureGrant => g.type === "feature" && !g.grants?.length && !g.minLevel;

/** "Resistance: Fire" / "抗性：火焰". */
const resistLabel = (d: string): LocalizedText => ({ en: `Resistance: ${(en.damage as Record<string, string>)[d] ?? d}`, zh: `抗性：${(zh.damage as Record<string, string>)[d] ?? d}` });

export function speciesToForm(e: SpeciesEntity | undefined, locale: "en" | "zh"): SpeciesForm {
  const sizes = sizesOf(e?.size);
  const f: SpeciesForm = { id: e?.id ?? newLocalId("species"), name: plain(e?.name, locale), summary: plain(e?.summary, locale), text: plain(e?.text, locale), sizes: sizes.length ? [...sizes] : ["medium"], speed: e?.speed ?? 30, darkvision: 0, skills: [], resist: [], spells: [], traits: [], extra: [], accent: e?.accent };
  const darkvision = e?.grants?.find(isDarkvision);
  for (const g of e?.grants ?? []) {
    if (g === darkvision) f.darkvision = darkvision.value as number;
    else if (g.type === "proficiency" && g.kind === "skill" && !g.level) f.skills.push(g.key);
    else if (g.type === "tag" && g.tag.startsWith("resist:")) f.resist.push(g.tag.slice(7));
    else if (isInnateSpell(g)) f.spells.push(g.spell);
    else if (isTrait(g)) f.traits.push({ id: g.id, name: plain(g.name, locale), text: plain(g.text, locale) });
    else f.extra.push(g);
  }
  return f;
}

/** `base` is the entity the form was read from: what the form didn't change (other language, tags, trait ids, labels) is kept. */
export function formToSpecies(f: SpeciesForm, base?: SpeciesEntity, locale: "en" | "zh" = "zh"): SpeciesEntity {
  const old = base?.grants ?? [];
  const grants: Grant[] = [];
  const darkvision = old.find(isDarkvision);
  if (f.darkvision > 0) grants.push(darkvision ? { ...darkvision, value: f.darkvision } : { type: "modifier", target: "sense.darkvision", op: "atLeast", value: f.darkvision, label: { en: "Darkvision", zh: "黑暗视觉" } });
  for (const key of f.skills) grants.push({ type: "proficiency", kind: "skill", key });
  for (const d of f.resist) grants.push(old.find((g) => g.type === "tag" && g.tag === `resist:${d}`) ?? { type: "tag", tag: `resist:${d}`, label: resistLabel(d) });
  for (const s of f.spells) grants.push(old.find((g) => isInnateSpell(g) && g.spell === s) ?? { type: "spell", spell: s, alwaysPrepared: true });
  for (const tr of f.traits) {
    const prev = old.find((g): g is FeatureGrant => isTrait(g) && g.id === tr.id);
    const name = keepL(prev?.name, locale, tr.name);
    // a trait not named in any language isn't one yet
    if (!name || (!plain(name, "en") && !plain(name, "zh"))) continue;
    grants.push({ ...prev, type: "feature", id: tr.id, name, text: keepL(prev?.text, locale, tr.text) });
  }
  grants.push(...f.extra);
  const sizes = f.sizes.length ? f.sizes : (["medium"] as const);
  const sameSizes = !!base && sizesOf(base.size).join() === sizes.join();
  return {
    ...base,
    id: f.id,
    type: "species",
    name: keepL(base?.name, locale, f.name) ?? L("?"),
    summary: keepL(base?.summary, locale, f.summary),
    text: keepL(base?.text, locale, f.text),
    size: sameSizes ? base.size : { en: sizes.map((s) => SIZE_NAMES[s][0]).join(" or "), zh: sizes.map((s) => SIZE_NAMES[s][1]).join("或") },
    speed: f.speed,
    accent: f.accent,
    tags: base ? base.tags : ["homebrew"],
    grants,
  };
}

export const WEAPON_PROPS = ["ammunition", "finesse", "heavy", "light", "loading", "reach", "thrown", "two-handed", "versatile"] as const;
export const MASTERIES = ["cleave", "graze", "nick", "push", "sap", "slow", "topple", "vex"] as const;
export const RARITIES = ["common", "uncommon", "rare", "very-rare", "legendary", "artifact"] as const;

export interface ItemForm {
  id: string;
  name: string;
  text: string;
  itemType: "gear" | "weapon" | "armor" | "tool";
  weight: number;
  cost: string;
  /** Weapons */
  damage: string;
  damageType: string;
  weaponCategory: "simple" | "martial";
  weaponKind: "melee" | "ranged";
  properties: string[];
  range: string;
  versatile: string;
  mastery: string;
  /** Armor */
  ac: number;
  armorCategory: "light" | "medium" | "heavy" | "shield";
  /** Magic items: "" = mundane. */
  rarity: string;
  attunement: boolean;
  /** Mechanics that apply while the item is equipped. */
  grants: Grant[];
  /** Using it uses one up. */
  consumable: boolean;
  /** What using it does (drink, throw, read...); undefined = not usable. */
  use?: ItemEntity["use"];
}

export function itemToForm(e: ItemEntity | undefined, locale: "en" | "zh"): ItemForm {
  const tags = e?.tags ?? [];
  return {
    id: e?.id ?? newLocalId("item"),
    name: plain(e?.name, locale),
    text: plain(e?.text, locale),
    itemType: (["gear", "weapon", "armor", "tool"].includes(e?.itemType ?? "") ? e?.itemType : "gear") as ItemForm["itemType"],
    weight: e?.weight ?? 0,
    cost: e?.cost ?? "",
    damage: e?.weapon?.damage ?? "1d6",
    damageType: e?.weapon?.damageType ?? "slashing",
    weaponCategory: e?.weapon?.category ?? "simple",
    weaponKind: e?.weapon?.kind ?? "melee",
    properties: e?.weapon?.properties ?? [],
    range: e?.weapon?.range ?? "",
    versatile: e?.weapon?.versatile ?? "",
    mastery: e?.weapon?.mastery ?? "",
    ac: e?.armor?.ac ?? 11,
    armorCategory: (e?.armor?.category as ItemForm["armorCategory"]) ?? "light",
    rarity: tags.find((t) => t.startsWith("rarity:"))?.slice(7) ?? "",
    attunement: tags.includes("attunement"),
    grants: e?.grants ?? [],
    consumable: !!e?.consumable,
    use: e?.use,
  };
}

export function formToItem(f: ItemForm, base?: ItemEntity, locale: "en" | "zh" = "zh"): ItemEntity {
  const keptTags = (base?.tags ?? []).filter((t) => !t.startsWith("rarity:") && !["attunement", "magic", "consumable", "gear", "weapon", "armor", "tool", "homebrew"].includes(t));
  const tags = [...new Set(["homebrew", f.itemType, ...keptTags, ...(f.rarity ? ["magic", `rarity:${f.rarity}`] : []), ...(f.attunement ? ["attunement"] : [])])];
  const out: ItemEntity = {
    ...(base ?? {}),
    id: f.id,
    type: "item",
    // keep pack / focus types the form doesn't offer
    itemType: base && !["gear", "weapon", "armor", "tool"].includes(base.itemType) && f.itemType === "gear" ? base.itemType : f.itemType,
    name: keepL(base?.name, locale, f.name) ?? L("?"),
    text: keepL(base?.text, locale, f.text),
    weight: f.weight || undefined,
    cost: f.cost || undefined,
    tags: f.consumable ? [...tags, "consumable"] : tags.filter((x) => x !== "consumable"),
    grants: f.grants.length ? f.grants : undefined,
    consumable: f.consumable || undefined,
    use: f.use,
  } as ItemEntity;
  if (f.itemType === "weapon")
    out.weapon = {
      ...(base?.weapon ?? {}),
      category: f.weaponCategory,
      kind: f.weaponKind,
      damage: f.damage,
      damageType: f.damageType,
      properties: f.properties,
      range: f.range || undefined,
      versatile: f.properties.includes("versatile") ? f.versatile || undefined : undefined,
      mastery: f.mastery || undefined,
    };
  else delete out.weapon;
  if (f.itemType === "armor") out.armor = { ...(base?.armor ?? {}), category: f.armorCategory, ac: f.ac, dexCap: f.armorCategory === "medium" ? 2 : f.armorCategory === "heavy" ? 0 : undefined } as ItemEntity["armor"];
  else delete out.armor;
  return out;
}

export const isLocalId = (id: string) => id.includes(":local-");
export type { Entity };
