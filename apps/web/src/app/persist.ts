import i18n from "i18next";
import { toast } from "../ui/Toast";

/** A write that failed (storage full, private mode...) must not look saved: say so. Never rejects. */
export function persist(p: Promise<unknown>): Promise<void> {
  return p.then(
    () => undefined,
    (e: Error) => toast({ content: `${i18n.t("app.saveFailed")} ${e?.name === "QuotaExceededError" ? i18n.t("app.storageFull") : ""}`.trim(), tone: "bad" }, 8000),
  );
}
