import { Engine, type Character } from "@forge/core";
import { srd52 } from "@forge/pack-srd52";
import i18n from "i18next";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { en } from "../locales/en";
import { toast } from "../ui/Toast";
import { readBackup, restoreBackup, type Backup } from "./backup";
import { useCharacters } from "./characters";
import type { StoredPack, StoredSound } from "./db";
import { usePacks } from "./packs";

// in-memory IndexedDB stand-in: each write to a table waits `delays[table].shift()` ms, and `failOn` makes the next write to that table throw
const fake = vi.hoisted(() => {
  const state = { delays: {} as Record<string, number[]>, failOn: undefined as string | undefined };
  const table = <T>(name: string, key: (row: T) => string) => {
    const rows = new Map<string, T>();
    const write = (fn: () => void) =>
      new Promise<void>((resolve, reject) =>
        setTimeout(() => {
          if (state.failOn === name) {
            state.failOn = undefined;
            return reject(new Error(`${name}: full`));
          }
          fn();
          resolve();
        }, state.delays[name]?.shift() ?? 0),
      );
    return {
      rows,
      toArray: async () => [...rows.values()],
      put: (r: T) => write(() => rows.set(key(r), structuredClone(r))),
      bulkPut: (rs: T[]) => write(() => rs.forEach((r) => rows.set(key(r), structuredClone(r)))),
      delete: (id: string) => write(() => rows.delete(id)),
      clear: () => write(() => rows.clear()),
    };
  };
  const db = {
    characters: table<Character>("characters", (c) => c.id),
    packs: table<StoredPack>("packs", (p) => p.id),
    sounds: table<StoredSound>("sounds", (s) => s.cue),
    transaction: (...args: unknown[]) => (args.at(-1) as () => Promise<void>)(),
  };
  return { state, db };
});
vi.mock("./db", () => ({ db: fake.db, requestPersistence: async () => undefined }));
vi.mock("../ui/Toast", () => ({ toast: vi.fn() }));

const engine = new Engine([srd52]);
const character = (id: string, extra: Partial<Character> = {}): Character => ({ ...engine.newCharacter(id), id, updatedAt: 1, ...extra });
const stored = (id: string): StoredPack => ({ id, origin: "homebrew", enabled: true, updatedAt: 1, pack: { id, version: "1", system: srd52.system, name: id, entities: [] } });
const backup = (b: Partial<Backup>): Backup => ({ format: "forge-backup", version: 1, at: 1, characters: [], packs: [], ...b });
const file = (data: unknown) => new File([JSON.stringify(data)], "forge-backup.json");
const turn = (id: string) => ({ id, at: 1, type: "turn.start" });
const future = (id: string) => ({ id, at: 2, type: "from.a.newer.version" });

beforeAll(async () => {
  await i18n.init({ lng: "en", resources: { en: { translation: en } } });
});

describe("restoring a backup", () => {
  beforeEach(() => {
    fake.state.delays = {};
    fake.state.failOn = undefined;
    for (const t of [fake.db.characters, fake.db.packs, fake.db.sounds]) t.rows.clear();
    useCharacters.setState({ byId: {} });
    usePacks.setState({ packs: [] });
    vi.mocked(toast).mockClear();
  });

  it("lets pack writes still in the queue land first, so they can't bring back what a replace removed", async () => {
    // one write on its way to disk, one queued behind it
    fake.state.delays = { packs: [30] };
    void usePacks.getState().save(stored("edited"));
    void usePacks.getState().save(stored("added"));
    await restoreBackup(backup({ packs: [stored("restored")] }), "replace");
    expect([...fake.db.packs.rows.keys()]).toEqual(["restored"]);
    expect(usePacks.getState().packs.map((p) => p.id)).toEqual(["restored"]);
  });

  it("reloads what did land when a merge fails partway, and still fails", async () => {
    fake.state.failOn = "packs";
    await expect(restoreBackup(backup({ characters: [character("c")], packs: [stored("p")] }), "merge")).rejects.toThrow("packs: full");
    expect(Object.keys(useCharacters.getState().byId)).toEqual(["c"]);
  });

  it("says in one toast how many log entries it had to leave out", async () => {
    const r = await readBackup(file({ characters: [{ ...character("a"), play: [turn("1"), future("2"), future("3")] }, { ...character("b"), play: [future("4")] }] }));
    if (!r.ok) throw new Error(r.error);
    expect(r.backup.characters.map((c) => c.play.length)).toEqual([1, 0]);
    await restoreBackup(r.backup, "replace");
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ content: "3 log entries in the backup couldn't be read and were skipped.", tone: "bad" }), expect.any(Number));
  });

  it("doesn't count characters a merge keeps the local copy of", async () => {
    const mine = character("a", { updatedAt: 5 });
    fake.db.characters.rows.set(mine.id, mine);
    useCharacters.setState({ byId: { a: mine } });
    const r = await readBackup(file({ characters: [{ ...character("a", { updatedAt: 2 }), play: [future("1")] }] }));
    if (!r.ok) throw new Error(r.error);
    await restoreBackup(r.backup, "merge");
    expect(toast).not.toHaveBeenCalled();
    expect(useCharacters.getState().byId.a?.updatedAt).toBe(5);
  });
});
