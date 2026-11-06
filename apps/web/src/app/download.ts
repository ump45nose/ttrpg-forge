/** Saves a blob as a file; characters that file systems reject become "_". */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.replace(/[\\/:*?"<>|]/g, "_");
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const downloadJson = (data: unknown, filename: string) => downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), filename);

export const downloadText = (text: string, filename: string, type = "text/markdown") => downloadBlob(new Blob([text], { type }), filename);
