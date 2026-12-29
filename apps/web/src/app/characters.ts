import { makeEvent, type Character, type NewEvent, type PlayEvent } from "@forge/core";
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { create } from "zustand";
import { toast } from "../ui/Toast";
import { db, requestPersistence } from "./db";
import i18n from "i18next";
import { persist } from "./persist";
import { announce, mergeCharacter, onOtherWindow } from "./sync";

interface CharacterStore {
  byId: Record<string, Character>;
  load(): Promise<void>;
  put(c: Character): void;
  update(id: string, fn: (c: Character) => Character): void;
  remove(id: string): void;
  /** Append a play event; returns it (for effects / undo toasts). */
  push(id: string, e: NewEvent): PlayEvent | undefined;
}

export const useCharacters = create<CharacterStore>()((set, get) => ({
  byId: {},
  async load() {
    const all = await db.characters.toArray();
    set({ byId: Object.fromEntries(all.map((c) => [c.id, c])) });
  },
  put(c) {
    set((s) => ({ byId: { ...s.byId, [c.id]: c } }));
    void persist(record(c));
    void requestPersistence();
  },
  update(id, fn) {
    const cur = get().byId[id];
    if (!cur) return;
    get().put({ ...fn(cur), updatedAt: Date.now() });
  },
  remove(id) {
    set((s) => {
      const byId = { ...s.byId };
      delete byId[id];
      return { byId };
    });
    void persist(db.characters.delete(id).then(() => announce({ kind: "character", id })));
  },
  push(id, e) {
    const cur = get().byId[id];
    if (!cur) return undefined;
    const ev = makeEvent(e);
    get().put({ ...cur, play: [...cur.play, ev], updatedAt: Date.now() });
    return ev;
  },
}));

/** Writes a character, together with any play event another window has recorded meanwhile. */
async function record(c: Character) {
  const merged = await db.transaction("rw", db.characters, async () => {
    const stored = await db.characters.get(c.id);
    const m = stored ? mergeCharacter(c, stored) : c;
    await db.characters.put(m);
    return m;
  });
  if (merged !== c) adopt(merged);
  announce({ kind: "character", id: c.id });
}

/** Takes in a stored copy, keeping what this window has done since. */
function adopt(stored: Character) {
  useCharacters.setState((s) => {
    const mine = s.byId[stored.id];
    const merged = mine ? mergeCharacter(mine, stored) : stored;
    return merged === mine ? s : { byId: { ...s.byId, [stored.id]: merged } };
  });
}

onOtherWindow(async (change) => {
  if (change.kind === "all") return useCharacters.getState().load();
  if (change.kind !== "character") return;
  const stored = await db.characters.get(change.id);
  if (stored) adopt(stored);
  else useCharacters.setState((s) => ({ byId: Object.fromEntries(Object.entries(s.byId).filter(([id]) => id !== change.id)) }));
});

export const useCharacter = (id: string) => useCharacters((s) => s.byId[id]);

/** A page for a character that doesn't exist (deleted, stale link): back to the library, saying why. */
export function useLeaveIfMissing(c: Character | undefined) {
  const navigate = useNavigate();
  useEffect(() => {
    if (c) return;
    toast({ content: i18n.t("app.noCharacter"), tone: "bad" });
    void navigate({ to: "/" });
  }, [c, navigate]);
}
