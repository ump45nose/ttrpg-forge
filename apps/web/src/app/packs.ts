import { loadPhb2024 } from "@forge/pack-phb2024";
import { srd52 } from "@forge/pack-srd52";
import { Engine, type Entity, type RulePack } from "@forge/core";
import { create } from "zustand";
import { toast } from "../ui/Toast";
import { db, type StoredPack } from "./db";
import i18n from "i18next";
import { host, useHostRevision } from "./host";
import { persist } from "./persist";
import { announce, onOtherWindow } from "./sync";

/** The always-present pack that holds custom backgrounds, species, items... made in the app. */
export const LOCAL_PACK_ID = "local:homebrew";

function localPack(entities: Entity[] = []): StoredPack {
  return {
    id: LOCAL_PACK_ID,
    origin: "local",
    enabled: true,
    updatedAt: Date.now(),
    pack: { id: LOCAL_PACK_ID, version: "1", system: srd52.system, name: { en: "My Homebrew", zh: "我的自定义" }, entities },
  };
}

/** User packs in load order; the local homebrew pack always loads last (highest priority). */
export function orderedPacks(packs: StoredPack[]): StoredPack[] {
  const rest = packs.filter((p) => p.id !== LOCAL_PACK_ID).sort((a, b) => (a.order ?? a.updatedAt) - (b.order ?? b.updatedAt));
  const local = packs.find((p) => p.id === LOCAL_PACK_ID);
  return local ? [...rest, local] : rest;
}

let writes: Promise<void> = Promise.resolve();
/** Changes are applied in memory at once; their writes run one at a time, in call order. */
function write(fn: () => Promise<unknown>): Promise<void> {
  return (writes = persist(writes.then(fn).then(() => announce({ kind: "packs" }))));
}

/** Resolves once every pack write queued so far has landed (a failed one has already been reported). */
export const pendingPackWrites = (): Promise<void> => writes;

interface PackStore {
  packs: StoredPack[];
  load(): Promise<void>;
  save(p: StoredPack): Promise<void>;
  remove(id: string): Promise<void>;
  /** Swap a pack with its neighbour in load order. */
  move(id: string, dir: -1 | 1): Promise<void>;
  /** Add or replace an entity in the local homebrew pack. */
  upsertLocal(e: Entity): Promise<void>;
  removeLocal(id: string): Promise<void>;
  /** Add or replace an entity in any user pack (keeps its position when replacing). */
  upsertIn(packId: string, e: Entity): Promise<void>;
  removeIn(packId: string, id: string): Promise<void>;
}

export const usePacks = create<PackStore>()((set, get) => ({
  packs: [],
  async load() {
    await writes;
    set({ packs: await db.packs.toArray() });
  },
  save(p) {
    const order = p.order ?? Math.max(0, ...get().packs.map((x) => x.order ?? 0)) + 1;
    // the local pack can't be switched off: house rules and new homebrew go there
    const next = { ...p, order, updatedAt: Date.now(), enabled: p.enabled || p.id === LOCAL_PACK_ID };
    set({ packs: [...get().packs.filter((x) => x.id !== p.id), next] });
    return write(() => db.packs.put(next));
  },
  remove(id) {
    set({ packs: get().packs.filter((x) => x.id !== id) });
    return write(() => db.packs.delete(id));
  },
  async move(id, dir) {
    const list = orderedPacks(get().packs).filter((p) => p.id !== LOCAL_PACK_ID);
    const i = list.findIndex((p) => p.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j]!, list[i]!];
    const renumbered = list.map((p, k) => ({ ...p, order: k + 1 }));
    set({ packs: [...renumbered, ...get().packs.filter((p) => p.id === LOCAL_PACK_ID)] });
    return write(() => db.packs.bulkPut(renumbered));
  },
  upsertLocal(e) {
    return get().upsertIn(LOCAL_PACK_ID, e);
  },
  removeLocal(id) {
    return get().removeIn(LOCAL_PACK_ID, id);
  },
  async upsertIn(packId, e) {
    const cur = get().packs.find((p) => p.id === packId) ?? (packId === LOCAL_PACK_ID ? localPack() : undefined);
    if (!cur) throw new Error(`unknown pack ${packId}`);
    const i = cur.pack.entities.findIndex((x) => x.id === e.id);
    const entities = i < 0 ? [...cur.pack.entities, e] : cur.pack.entities.map((x, j) => (j === i ? e : x));
    await get().save({ ...cur, pack: { ...cur.pack, entities } });
  },
  async removeIn(packId, id) {
    const cur = get().packs.find((p) => p.id === packId);
    if (!cur) return;
    await get().save({ ...cur, pack: { ...cur.pack, entities: cur.pack.entities.filter((x) => x.id !== id) } });
  },
}));

onOtherWindow((c) => {
  if (c.kind !== "character") void usePacks.getState().load();
});

/** Delete a pack at once, with a few seconds to take it back (nothing else is lost: it's put back whole). */
export async function removePackUndoable(p: StoredPack, name: string) {
  await usePacks.getState().remove(p.id);
  toast({ content: i18n.t("homebrew.packDeleted", { name }), action: { label: i18n.t("common.undo"), run: () => void usePacks.getState().save(p) } }, 8000);
}

/**
 * Point-buy house rule from Settings: stored in the local pack's systemConfig (it loads last, so
 * it wins). `null` goes back to whatever the other packs say.
 */
export async function setLocalPointBuy(pb: { max: number; budget: number } | null): Promise<void> {
  const st = usePacks.getState();
  const cur = st.packs.find((p) => p.id === LOCAL_PACK_ID) ?? localPack();
  const { pointBuy: _old, ...rest } = cur.pack.systemConfig ?? {};
  const systemConfig = pb ? { ...rest, pointBuy: { ...(_old ?? {}), ...pb } } : rest;
  await st.save({ ...cur, pack: { ...cur.pack, systemConfig } });
}

/** SRD always; the 2024 PHB only when its data was generated locally (see packs/phb-2024). */
export const BASE_PACKS: RulePack[] = [srd52];

/** Adds the PHB (a separate chunk) before the first render, so no character ever sees it missing. */
export async function loadBasePacks() {
  const phb = await loadPhb2024();
  if (phb && !BASE_PACKS.some((p) => p.id === phb.id)) BASE_PACKS.push(phb);
}

let baseIdCache: { n: number; ids: Set<string> } | undefined;
/**
 * Whether an id comes from a built-in pack (SRD, PHB). Looked up lazily: the PHB arrives
 * as a separate chunk, so anything computed at import time would miss it.
 */
export function isBaseEntity(id: string): boolean {
  if (baseIdCache?.n !== BASE_PACKS.length) baseIdCache = { n: BASE_PACKS.length, ids: new Set(BASE_PACKS.flatMap((p) => p.entities.map((e) => e.id))) };
  return baseIdCache.ids.has(id);
}

let engineCache: { rev: number; user: StoredPack[]; base: number; engine: Engine } | undefined;
/** Built once per plugin revision (`rev`), user pack list and base pack count, then shared by every caller. */
export function engineFor(rev: number, user: StoredPack[]): Engine {
  if (engineCache?.rev !== rev || engineCache.user !== user || engineCache.base !== BASE_PACKS.length) {
    const enabledUser = orderedPacks(user)
      .filter((p) => p.enabled || p.id === LOCAL_PACK_ID)
      .map((p) => p.pack);
    engineCache = { rev, user, base: BASE_PACKS.length, engine: new Engine([...BASE_PACKS, ...host.get("rulePacks"), ...enabledUser]) };
  }
  return engineCache.engine;
}

/** One engine over: base SRD → plugin packs → user packs in order → local homebrew. */
export function useEngine(): Engine {
  return engineFor(useHostRevision(), usePacks((s) => s.packs));
}

/** Id of the user pack (local homebrew, house rules, imports) that currently provides an entity, if any. */
export function userPackOf(engine: Engine, id: string, userPackIds: ReadonlySet<string>): string | undefined {
  const owner = engine.reg.packOf(id);
  return owner && userPackIds.has(owner) ? owner : undefined;
}

/** {@link userPackOf} for one entity, kept up to date as packs change. */
export function useUserEntity(id: string | undefined): string | undefined {
  const engine = useEngine();
  const user = usePacks((s) => s.packs);
  return id ? userPackOf(engine, id, new Set(user.map((p) => p.id))) : undefined;
}

/**
 * Entities a character depends on that come from the user's own packs (local homebrew,
 * house rules, imported packs; including their versions of built-in entries), bundled into
 * exports so the file opens elsewhere.
 */
export function userEntitiesFor(engine: Engine, ids: Iterable<string>, userPackIds: ReadonlySet<string> = new Set(usePacks.getState().packs.map((p) => p.id))): Entity[] {
  const out = new Map<string, Entity>();
  for (const id of ids) {
    if (!userPackOf(engine, id, userPackIds)) continue;
    const e = engine.reg.get(id);
    if (e) out.set(id, e);
  }
  return [...out.values()];
}
