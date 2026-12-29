import { create } from "zustand";
import { persist } from "zustand/middleware";
import { EMPTY, type Combatant, type Encounter } from "./order";

const KEY = "forge.encounter";

interface EncounterStore extends Encounter {
  change(fn: (e: Encounter) => Encounter): void;
  patch(id: string, p: Partial<Combatant>): void;
}

/** The fight on the DM's screen. Kept on this device so a reload or a locked phone doesn't lose it. */
export const useEncounter = create<EncounterStore>()(
  persist(
    (set) => ({
      ...EMPTY,
      change: (fn) => set((s) => fn({ list: s.list, turn: s.turn, round: s.round })),
      patch: (id, p) => set((s) => ({ list: s.list.map((c) => (c.id === id ? { ...c, ...p } : c)) })),
    }),
    { name: KEY, version: 1 },
  ),
);

// a second window shows the same fight
if (typeof window !== "undefined") window.addEventListener("storage", (e) => e.key === KEY && void useEncounter.persist.rehydrate());
