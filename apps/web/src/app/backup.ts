import { parseCharacter, parseRulePack, type Character } from "@forge/core";
import i18n from "i18next";
import { toast } from "../ui/Toast";
import { useCharacters } from "./characters";
import { db, type StoredPack, type StoredSound } from "./db";
import { downloadJson } from "./download";
import { loadCueSounds } from "./sound";
import { pendingPackWrites, usePacks } from "./packs";
import { announce } from "./sync";
import { keepLocalKey, portableSettings, useSettings, type Settings } from "./settings";

/** Everything that lives only on this device: characters, user packs and settings. */
export interface Backup {
  format: "forge-backup";
  version: 1;
  at: number;
  characters: Character[];
  packs: StoredPack[];
  settings?: Partial<Settings>;
  /** The player's replacement feedback sounds. */
  sounds?: StoredSound[];
}

const WEEK = 7 * 24 * 3600 * 1000;

export async function downloadBackup() {
  const settings = portableSettings(useSettings.getState());
  const b: Backup = {
    format: "forge-backup",
    version: 1,
    at: Date.now(),
    characters: Object.values(useCharacters.getState().byId),
    packs: usePacks.getState().packs,
    settings,
    sounds: await db.sounds.toArray(),
  };
  // only a file that was really written counts as a backup
  if (!(await downloadJson(b, `forge-backup-${new Date().toISOString().slice(0, 10)}.json`))) return;
  useSettings.getState().set({ lastBackup: b.at, backupSnoozed: undefined });
}

/** Should the library nudge for a backup? Only once there is something to lose. */
export function backupDue(now = Date.now()): boolean {
  const { lastBackup, backupSnoozed } = useSettings.getState();
  const chars = Object.values(useCharacters.getState().byId);
  if (!chars.length) return false;
  if (backupSnoozed && now < backupSnoozed) return false;
  const since = lastBackup ?? Math.min(...chars.map((c) => c.createdAt));
  return now - since > WEEK;
}

export const snoozeBackup = () => useSettings.getState().set({ backupSnoozed: Date.now() + WEEK });

export type ReadBackup = { ok: true; backup: Backup; skipped: number } | { ok: false; error: string };

/** Log entries `parseCharacter` dropped from each character read out of a backup file; reported once the restore has written them. */
const droppedEvents = new WeakMap<Character, number>();

/** Accepts this format and the older `{characters, packs}` export; invalid entries are skipped, not fatal. */
export async function readBackup(file: File): Promise<ReadBackup> {
  try {
    const raw = JSON.parse(await file.text()) as Partial<Backup>;
    if (!raw || !Array.isArray(raw.characters)) return { ok: false, error: "not a Forge backup" };
    let skipped = 0;
    const characters: Character[] = [];
    for (const c of raw.characters) {
      const r = parseCharacter(c);
      if (!r.ok) skipped++;
      else {
        characters.push(r.value);
        if (r.warnings) droppedEvents.set(r.value, r.warnings.length);
      }
    }
    const packs: StoredPack[] = [];
    for (const p of Array.isArray(raw.packs) ? raw.packs : []) {
      const r = parseRulePack(p?.pack);
      if (r.ok) packs.push({ ...p, pack: r.value });
      else skipped++;
    }
    const sounds = (Array.isArray(raw.sounds) ? raw.sounds : []).filter((s): s is StoredSound => typeof s?.cue === "string" && typeof s.data === "string" && s.data.startsWith("data:audio/"));
    return { ok: true, skipped, backup: { format: "forge-backup", version: 1, at: raw.at ?? 0, characters, packs, settings: raw.settings, sounds } };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/**
 * merge: keep whichever copy of a character / pack was changed last.
 * replace: this device ends up exactly like the backup (settings included).
 */
export async function restoreBackup(b: Backup, mode: "merge" | "replace") {
  // a pack write still in the queue would otherwise land after the restore and bring back what it replaced
  await pendingPackWrites();
  const chars = useCharacters.getState();
  const packs = usePacks.getState();
  const newer = <T extends { id: string; updatedAt: number }>(mine: T | undefined, theirs: T) => !mine || theirs.updatedAt > mine.updatedAt;
  const characters = mode === "replace" ? b.characters : b.characters.filter((c) => newer(chars.byId[c.id], c));
  try {
    if (mode === "replace") {
      await db.transaction("rw", db.characters, db.packs, db.sounds, async () => {
        await db.characters.clear();
        await db.packs.clear();
        await db.sounds.clear();
        await db.characters.bulkPut(characters);
        await db.packs.bulkPut(b.packs);
        await db.sounds.bulkPut(b.sounds ?? []);
      });
      if (b.settings) useSettings.getState().set(keepLocalKey(b.settings, useSettings.getState()));
    } else {
      await db.characters.bulkPut(characters);
      await db.packs.bulkPut(b.packs.filter((p) => newer(packs.packs.find((x) => x.id === p.id), p)));
      const mine = new Map((await db.sounds.toArray()).map((s) => [s.cue, s]));
      await db.sounds.bulkPut((b.sounds ?? []).filter((s) => !mine.has(s.cue) || s.updatedAt > mine.get(s.cue)!.updatedAt));
    }
  } finally {
    // a merge isn't one transaction: when it fails partway, what did land must show
    await Promise.all([chars.load(), packs.load(), loadCueSounds()]);
    announce({ kind: "all" });
  }
  const dropped = characters.reduce((n, c) => n + (droppedEvents.get(c) ?? 0), 0);
  if (dropped) toast({ content: i18n.t("backup.logDropped", { count: dropped }), tone: "bad" }, 8000);
}

/** Playtest notes from every character, each with the few events that led up to it, as Markdown. */
export function feedbackNotes(characters: Character[]): { count: number; markdown: string } {
  const out: string[] = ["# Forge playtest notes", ""];
  let count = 0;
  for (const c of characters) {
    c.play.forEach((e, i) => {
      if (e.type !== "note" || !e.feedback) return;
      count++;
      out.push(`## ${new Date(e.at).toLocaleString()} · ${c.name}`, "", e.text, "", "<details><summary>context</summary>", "", "```json");
      for (const prev of c.play.slice(Math.max(0, i - 6), i)) out.push(JSON.stringify({ ...prev, id: undefined }));
      out.push("```", "", "</details>", "");
    });
  }
  return { count, markdown: out.join("\n") };
}

/** Whether the browser promised not to evict our data, and how much we use. */
export async function storageStatus(): Promise<{ persisted: boolean | null; usage?: number }> {
  try {
    const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : null;
    const est = navigator.storage?.estimate ? await navigator.storage.estimate() : undefined;
    return { persisted, usage: est?.usage };
  } catch {
    return { persisted: null };
  }
}
