import { srd52 } from "@forge/pack-srd52";
import { Engine, makeEvent, type Character } from "@forge/core";
import { expect, it } from "vitest";
import { mergeCharacter } from "./sync";

const base: Character = { ...new Engine([srd52]).newCharacter("Lyra"), updatedAt: 1 };
const hurt = (amount: number, at: number) => ({ ...makeEvent({ type: "hp.damage", amount }), at });

it("two windows' play events both survive, and the later build wins", () => {
  const first = hurt(1, 1);
  const a = { ...base, play: [first, hurt(7, 3)], updatedAt: 3 };
  const b = { ...base, name: "Mira", play: [first, hurt(3, 2)], updatedAt: 4 };
  const m = mergeCharacter(a, b);
  expect(m.play.map((e) => (e as { amount: number }).amount)).toEqual([1, 3, 7]);
  expect(m.name).toBe("Mira");
  expect(mergeCharacter(b, a)).toEqual({ ...m, name: "Mira" });
});

it("an older copy with nothing new changes nothing", () => {
  const a = { ...base, play: [hurt(1, 1)], updatedAt: 2 };
  expect(mergeCharacter(a, base)).toBe(a);
});
