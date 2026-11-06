import { Engine, type ItemEntity } from "@forge/core";
import { srd52 } from "@forge/pack-srd52";
import { describe, expect, it } from "vitest";
import { equippable, equipWord, itemStat } from "./items";

const reg = new Engine([srd52]).reg;
const item = (id: string) => reg.getOf("item", `item:${id}`)!;
const stat = (e: ItemEntity | undefined) => itemStat(e, { damage: (d) => d, usable: "usable" });

describe("item helpers", () => {
  it("armor shows its AC and how much Dexterity it adds", () => {
    expect(stat(item("leather-armor"))).toBe("AC 11 + Dex");
    expect(stat(item("chain-shirt"))).toBe("AC 13 + Dex (2)");
    expect(stat(item("chain-mail"))).toBe("AC 16");
    expect(stat(item("shield"))).toBe("AC +2");
  });

  it("medium armor shows its own Dexterity cap, 2 when it doesn't say", () => {
    const shirt = item("chain-shirt");
    expect(stat({ ...shirt, armor: { ...shirt.armor!, dexCap: 3 } })).toBe("AC 13 + Dex (3)");
    expect(stat({ ...shirt, armor: { ...shirt.armor!, dexCap: undefined } })).toBe("AC 13 + Dex (2)");
  });

  it("weapons show damage, and range when they have one", () => {
    expect(stat(item("longsword"))).toBe("1d8 slashing");
    expect(stat(item("longbow"))).toBe("1d8 piercing · 150/600");
  });

  it("other gear shows what using it does, or nothing", () => {
    expect(stat(item("potion-of-healing"))).toBe("♥ 2d4 + 2");
    expect(stat(item("alchemists-fire"))).toBe("1d4 fire");
    expect(stat(item("antitoxin"))).toBe("usable");
    expect(stat(item("crowbar"))).toBeUndefined();
    expect(stat(undefined)).toBeUndefined();
  });

  it("only armor, weapons and items with mechanics can be equipped; armor is worn", () => {
    expect(equippable(item("shield"))).toBe(true);
    expect(equippable(item("dagger"))).toBe(true);
    expect(equippable(item("potion-of-healing"))).toBe(false);
    expect(equippable({ ...item("crowbar"), grants: [{ type: "modifier", target: "ac", value: 1 }] })).toBe(true);
    expect(equippable(undefined)).toBe(false);
    expect(equipWord(item("chain-mail"), "do")).toBe("inventory.equip");
    expect(equipWord(item("dagger"), "done")).toBe("inventory.wielded");
    expect(equipWord(item("dagger"), "undo")).toBe("inventory.unwield");
  });
});
