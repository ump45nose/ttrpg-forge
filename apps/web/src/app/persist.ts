import i18n from "i18next";
import { toast } from "../ui/Toast";

/** "Storage is full…" when a write failed for lack of space, else nothing. */
export const quotaHint = (e: unknown) => ((e as Error)?.name === "QuotaExceededError" ? i18n.t("app.storageFull") : "");

/** A write that failed (storage full, private mode...) must not look saved: say so. Never rejects. */
export function persist(p: Promise<unknown>): Promise<void> {
  return p.then(
    () => undefined,
    (e: unknown) => toast({ content: `${i18n.t("app.saveFailed")} ${quotaHint(e)}`.trim(), tone: "bad" }, 8000),
  );
}
