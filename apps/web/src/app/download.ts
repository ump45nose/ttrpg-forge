import { Capacitor, registerPlugin } from "@capacitor/core";
import i18n from "i18next";
import { toast } from "../ui/Toast";

/** The APK's own "save as" (android/.../FileSaverPlugin.java): a WebView ignores blob downloads. */
const FileSaver = registerPlugin<{ save(file: { name: string; type: string; data: string }): Promise<{ saved: boolean }> }>("FileSaver");

/**
 * Saves text as a file; characters that file systems reject become "_".
 * Resolves false when nothing was saved (the player backed out of the APK's file picker, or it failed).
 */
export async function downloadText(text: string, filename: string, type = "text/markdown"): Promise<boolean> {
  const name = filename.replace(/[\\/:*?"<>|]/g, "_");
  if (Capacitor.isNativePlatform()) {
    try {
      const { saved } = await FileSaver.save({ name, type, data: text });
      if (saved) toast({ content: i18n.t("app.fileSaved", { name }), tone: "good" });
      return saved;
    } catch (e) {
      console.error(e);
      toast({ content: i18n.t("app.fileSaveFailed"), tone: "bad" }, 8000);
      return false;
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export const downloadJson = (data: unknown, filename: string): Promise<boolean> => downloadText(JSON.stringify(data, null, 2), filename, "application/json");
