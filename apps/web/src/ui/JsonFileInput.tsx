import type { Ref } from "react";

/** Hidden picker for one JSON file; open it with `ref.current?.click()`. */
export function JsonFileInput({ ref, onFile }: { ref: Ref<HTMLInputElement>; onFile: (f: File) => unknown }) {
  return (
    <input
      ref={ref}
      type="file"
      accept="application/json,.json"
      hidden
      onChange={(e) => {
        const f = e.target.files?.[0];
        // cleared so picking the same file again still fires
        e.target.value = "";
        if (f) void onFile(f);
      }}
    />
  );
}
