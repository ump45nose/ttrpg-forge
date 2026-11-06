import { useEffect, useState } from "react";

export function useMediaQuery(q: string): boolean {
  const [m, setM] = useState(() => typeof matchMedia !== "undefined" && matchMedia(q).matches);
  useEffect(() => {
    const mq = matchMedia(q);
    const on = () => setM(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [q]);
  return m;
}

export const useIsDesktop = () => useMediaQuery("(min-width: 1024px)");
export const useIsTablet = () => useMediaQuery("(min-width: 768px)");

/**
 * Wraps a confirm handler so it runs once per `key` (a dialog's subject): closing
 * dialogs keep their buttons on screen while they animate out, and a double tap
 * must not spend resources twice. With `onError`, an async handler that fails is
 * reported there and can be tried again.
 */
export function useOnce<A extends unknown[]>(key: unknown, fn: (...args: A) => void | Promise<void>, onError?: (e: unknown) => void): (...args: A) => void {
  const [state] = useState(() => ({ key, done: false }));
  if (state.key !== key) {
    state.key = key;
    state.done = false;
  }
  return (...args: A) => {
    if (state.done) return;
    state.done = true;
    const r = fn(...args);
    if (onError && r instanceof Promise)
      r.catch((e: unknown) => {
        if (state.key === key) state.done = false;
        onError(e);
      });
  };
}

/** The value, or the last one that wasn't null: a closing sheet keeps showing its subject while it animates out. */
export function useLastDefined<T>(value: T): T {
  const [last, setLast] = useState(value);
  if (value != null && value !== last) setLast(value);
  return value ?? last;
}

/** ⌘Z / Ctrl+Z undoes, with Shift redoes; text fields keep their own undo. */
export function useUndoHotkeys(undo: () => void, redo: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
      if ((e.target as HTMLElement)?.closest("input,textarea")) return;
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);
}

/**
 * The class colour as `--class` on <html>, so portaled drawers and popovers share it.
 * With `transition`, colour changes fade (the builder, while a class is being picked).
 */
export function useClassAccent(accent: string | undefined, transition = false) {
  useEffect(() => {
    const root = document.documentElement;
    if (accent) root.style.setProperty("--class", accent);
    return () => {
      root.style.removeProperty("--class");
    };
  }, [accent]);
  useEffect(() => {
    if (!transition) return;
    const root = document.documentElement;
    root.classList.add("class-transition");
    return () => root.classList.remove("class-transition");
  }, [transition]);
}
