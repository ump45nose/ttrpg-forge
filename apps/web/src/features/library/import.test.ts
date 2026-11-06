import { Engine } from "@forge/core";
import { srd52 } from "@forge/pack-srd52";
import { describe, expect, it, vi } from "vitest";
import { importCharacterFile } from "./transfer";

vi.mock("../../ui/Confirm", () => ({ confirmDialog: vi.fn() }));

describe("character import", () => {
  it("hands on the play events it had to drop, so the library can say so", async () => {
    const c = new Engine([srd52]).newCharacter("Lyra");
    const play = [
      { id: "e1", at: 1, type: "turn.start" },
      { id: "e2", at: 2, type: "from.a.newer.version" },
    ];
    const r = await importCharacterFile(new File([JSON.stringify({ ...c, play })], "lyra.forge.json"));
    if (!r.ok) throw new Error(r.errors.join("; "));
    expect(r.value.character.play.map((e) => e.id)).toEqual(["e1"]);
    expect(r.warnings).toHaveLength(1);
    expect(r.value.character.id).not.toBe(c.id);
  });

  it("has no warnings when the whole log was read", async () => {
    const c = new Engine([srd52]).newCharacter("Lyra");
    const r = await importCharacterFile(new File([JSON.stringify(c)], "lyra.forge.json"));
    expect(r.ok && r.warnings).toBeUndefined();
  });
});
