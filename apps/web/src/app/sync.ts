import type { Character } from "@forge/core";

/**
 * Two windows (or an installed app and a browser tab) share one database but each keeps its own copy in
 * memory. After a write lands, the window says what changed and the others read that back in.
 */
export type Change = { kind: "character"; id: string } | { kind: "packs" } | { kind: "all" };

const channel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("forge");
// Node (tests) keeps the process alive while a channel is open
(channel as { unref?: () => void } | undefined)?.unref?.();

export const announce = (c: Change) => channel?.postMessage(c);

/** Calls `fn` for changes made by other windows. */
export const onOtherWindow = (fn: (c: Change) => void) => channel?.addEventListener("message", (e: MessageEvent<Change>) => fn(e.data));

/**
 * Two copies of one character as one: the build and details of whichever changed last, and every play
 * event of both. The log only ever grows (undo is an event too), so nothing removed can come back.
 * Returns `a` itself when `b` adds nothing.
 */
export function mergeCharacter(a: Character, b: Character): Character {
  const known = new Set(a.play.map((e) => e.id));
  const extra = b.play.filter((e) => !known.has(e.id));
  const newer = b.updatedAt > a.updatedAt ? b : a;
  if (!extra.length) return newer === a ? a : { ...b, play: a.play };
  return { ...newer, play: [...a.play, ...extra].sort((x, y) => x.at - y.at) };
}
