import { useEffect, useRef } from "react";

/**
 * Back (the phone's button or gesture, or the browser's) closes the open panel before it leaves the page.
 *
 * While a panel is open the browser history gets one extra entry for the same address (the guard).
 * Going back lands on the entry under it: with a panel still open that closes the panel, and otherwise
 * (the panel was closed by hand) goes back once more, so the guard is never felt. Closing by hand leaves
 * the guard in place rather than calling history.back(), which would race with a navigation that starts
 * at the same moment ("pick a sample": close the sheet, open the character).
 *
 * The router never sees the guard: it is pushed with the browser's own methods (the router patches the
 * ones on `window.history`), and its popstate stops here.
 */
const GUARD = "__guard";
const UNDER = "__underGuard";

const layers: { close: () => void }[] = [];
const entry = () => (window.history.state ?? {}) as Record<string, unknown>;

function addGuard() {
  if (!layers.length || entry()[GUARD]) return;
  const { [UNDER]: _under, ...state } = entry();
  History.prototype.replaceState.call(window.history, { ...state, [UNDER]: true }, "");
  History.prototype.pushState.call(window.history, { ...state, [GUARD]: true }, "");
}

function closeTop() {
  layers.at(-1)?.close();
  // a panel that is still open (it asked first, or another was under it) needs its guard back
  setTimeout(addGuard, 60);
}

if (typeof window !== "undefined") {
  // capture: ahead of the router's own popstate listener
  window.addEventListener(
    "popstate",
    (e) => {
      const { [UNDER]: under, [GUARD]: guard, ...state } = entry();
      // back on a guard from a later page, or by the browser's forward: an ordinary entry from now on
      if (guard) History.prototype.replaceState.call(window.history, state, "");
      if (!under) return;
      e.stopImmediatePropagation();
      History.prototype.replaceState.call(window.history, state, "");
      if (layers.length) closeTop();
      else window.history.back();
    },
    true,
  );
}

/** Closes the topmost panel; false when none is open. */
export function closeTopPanel(): boolean {
  if (!layers.length) return false;
  closeTop();
  return true;
}

/** While `open`, going back calls `close` instead of leaving the page. */
export function useBackCloses(open: boolean, close: () => void) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    const layer = { close: () => latest.current() };
    layers.push(layer);
    addGuard();
    return () => {
      layers.splice(layers.indexOf(layer), 1);
    };
  }, [open]);
}

/** Put inside a popover or menu's content: going back closes it, as Escape does. */
export function BackCloses() {
  useBackCloses(true, () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  return null;
}
