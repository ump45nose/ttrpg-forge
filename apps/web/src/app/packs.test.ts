import { Engine, type Entity, type RulePack } from "@forge/core";
import { srd52 } from "@forge/pack-srd52";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "../ui/Toast";
import type { StoredPack } from "./db";
import { host } from "./host";
import { BASE_PACKS, engineFor, LOCAL_PACK_ID, orderedPacks, pendingPackWrites, setLocalPointBuy, userPackOf, usePacks } from "./packs";

// in-memory IndexedDB stand-in: each write waits `delays.shift()` ms, and `fail` makes the next one throw
const fake = vi.hoisted(() => {
  const state = { rows: new Map<string, StoredPack>(), delays: [] as number[], fail: undefined as Error | undefined };
  const write = (fn: () => void) =>
    new Promise<void>((resolve, reject) =>
      setTimeout(() => {
        const e = state.fail;
        state.fail = undefined;
        if (e) return reject(e);
        fn();
        resolve();
      }, state.delays.shift() ?? 0),
    );
  const packs = {
    toArray: async () => [...state.rows.values()],
    put: (p: StoredPack) => write(() => state.rows.set(p.id, structuredClone(p))),
    bulkPut: (ps: StoredPack[]) => write(() => ps.forEach((p) => state.rows.set(p.id, structuredClone(p)))),
    delete: (id: string) => write(() => state.rows.delete(id)),
  };
  return { state, db: { packs } };
});
vi.mock("./db", () => ({ db: fake.db }));
vi.mock("../ui/Toast", () => ({ toast: vi.fn() }));

const pack = (id: string, entities: Entity[] = []): RulePack => ({ id, version: "1", system: srd52.system, name: id, entities });
const stored = (id: string, extra: Partial<StoredPack> = {}): StoredPack => ({ id, origin: "homebrew", enabled: true, updatedAt: 1, pack: pack(id), ...extra });
const ids = (e: Engine) => e.reg.packs.map((p) => p.id);
const feat = srd52.entities.find((e) => e.type === "feat")!;
const homebrew = { ...feat, id: "local:feat-test" } as Entity;

describe("one engine for every useEngine() caller", () => {
  const user = [stored("house:a")];

  it("is the same instance while plugins, user packs and base packs stay the same", () => {
    expect(engineFor(host.revision, user)).toBe(engineFor(host.revision, user));
  });

  it("is rebuilt when the user packs change", () => {
    const before = engineFor(host.revision, user);
    const after = engineFor(host.revision, [...user, stored("house:b")]);
    expect(after).not.toBe(before);
    expect(ids(after)).toContain("house:b");
  });

  it("is rebuilt when a plugin contributes rules", () => {
    const before = engineFor(host.revision, user);
    host.register({ manifest: { id: "test.rules", version: "1.0.0", name: "rules", engine: "^0.1.0", kind: "data" }, contributes: { rulePacks: [pack("plugin:rules")] } });
    const after = engineFor(host.revision, user);
    expect(after).not.toBe(before);
    expect(ids(after)).toContain("plugin:rules");
  });

  it("is rebuilt when a base pack arrives late (the PHB chunk)", () => {
    const before = engineFor(host.revision, user);
    BASE_PACKS.push(pack("phb:late"));
    try {
      const after = engineFor(host.revision, user);
      expect(after).not.toBe(before);
      expect(ids(after)).toContain("phb:late");
    } finally {
      BASE_PACKS.pop();
    }
  });

  it("always loads the local homebrew pack, even if it was switched off before", () => {
    const local = stored(LOCAL_PACK_ID, { origin: "local", enabled: false, pack: pack(LOCAL_PACK_ID, [homebrew]) });
    expect(engineFor(host.revision, [local]).reg.packOf(homebrew.id)).toBe(LOCAL_PACK_ID);
  });
});

describe("which user pack provides an entity", () => {
  it("is the user pack whose version wins, and none for built-in, plugin or unknown content", () => {
    const spell = srd52.entities.find((e) => e.type === "spell")!;
    const engine = new Engine([srd52, pack("plugin:rules", [{ ...feat, id: "plugin:feat" } as Entity]), pack("house:a", [homebrew, feat])]);
    const user = new Set(["house:a"]);
    expect(userPackOf(engine, homebrew.id, user)).toBe("house:a");
    expect(userPackOf(engine, feat.id, user)).toBe("house:a");
    expect(userPackOf(engine, spell.id, user)).toBeUndefined();
    expect(userPackOf(engine, "plugin:feat", user)).toBeUndefined();
    expect(userPackOf(engine, "feat:nope", user)).toBeUndefined();
  });
});

describe("user pack store", () => {
  const seed = (packs: StoredPack[]) => {
    fake.state.rows = new Map(packs.map((p) => [p.id, structuredClone(p)]));
    usePacks.setState({ packs });
  };
  const order = (packs: StoredPack[]) => orderedPacks(packs).map((p) => p.id);

  beforeEach(() => {
    fake.state.delays = [];
    fake.state.fail = undefined;
    vi.mocked(toast).mockClear();
    seed([]);
  });

  it("moves a pack two places on two quick taps, on screen and on disk", async () => {
    seed([stored("a", { order: 1 }), stored("b", { order: 2 }), stored("c", { order: 3 })]);
    fake.state.delays = [30, 0];
    await Promise.all([usePacks.getState().move("a", 1), usePacks.getState().move("a", 1)]);
    expect(order(usePacks.getState().packs)).toEqual(["b", "c", "a"]);
    expect(order([...fake.state.rows.values()])).toEqual(["b", "c", "a"]);
  });

  it("keeps both a new homebrew entity and a point-buy change made at the same time", async () => {
    seed([stored(LOCAL_PACK_ID, { origin: "local" })]);
    fake.state.delays = [30, 0];
    await Promise.all([usePacks.getState().upsertLocal(homebrew), setLocalPointBuy({ max: 15, budget: 30 })]);
    for (const local of [usePacks.getState().packs[0]!, fake.state.rows.get(LOCAL_PACK_ID)!]) {
      expect(local.pack.entities.map((e) => e.id)).toEqual([homebrew.id]);
      expect(local.pack.systemConfig?.pointBuy).toMatchObject({ max: 15, budget: 30 });
    }
  });

  it("never stores the local pack as switched off", async () => {
    seed([stored(LOCAL_PACK_ID, { origin: "local", enabled: false })]);
    await usePacks.getState().upsertLocal(homebrew);
    expect(usePacks.getState().packs[0]!.enabled).toBe(true);
    expect(fake.state.rows.get(LOCAL_PACK_ID)!.enabled).toBe(true);
  });

  it("says so when a write fails, without rejecting", async () => {
    fake.state.fail = Object.assign(new Error("full"), { name: "QuotaExceededError" });
    await expect(usePacks.getState().save(stored("a"))).resolves.toBeUndefined();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ tone: "bad" }), expect.any(Number));
    // the queue keeps going after a failure
    await usePacks.getState().save(stored("b"));
    expect([...fake.state.rows.keys()]).toEqual(["b"]);
  });

  it("can be waited on until every write queued so far is done, a failed one included", async () => {
    fake.state.delays = [30, 0];
    fake.state.fail = new Error("full");
    void usePacks.getState().save(stored("a"));
    void usePacks.getState().save(stored("b"));
    await expect(pendingPackWrites()).resolves.toBeUndefined();
    expect([...fake.state.rows.keys()]).toEqual(["b"]);
  });
});
