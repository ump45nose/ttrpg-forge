import type { ItemView } from "@forge/core";
import { describe, expect, it } from "vitest";
import { coinText, coinTotals, isCoinItem, itemCoins } from "./coins";

const t = ((k: string) => k.replace("coin.", "")) as unknown as Parameters<typeof coinText>[0];
const stack = (item: string, qty: number): ItemView => ({ key: `kit/${item}#${qty}`, item, qty, equipped: false, granted: true });

describe("coin helpers", () => {
  it("tells coin items from other gear", () => {
    expect(isCoinItem("item:gp")).toBe(true);
    expect(isCoinItem("item:pp")).toBe(true);
    expect(isCoinItem("item:gp-pouch")).toBe(false);
    expect(isCoinItem("item:dagger")).toBe(false);
  });

  it("adds coin items to the build's own currency", () => {
    const items = [stack("item:gp", 15), stack("item:dagger", 2), stack("item:gp", 10), stack("item:sp", 3)];
    expect(itemCoins(items, "gp")).toBe(25);
    expect(itemCoins(items, "cp")).toBe(0);
    expect(coinTotals(items, { gp: -5, cp: 7 })).toEqual({ pp: 0, gp: 20, ep: 0, sp: 3, cp: 7 });
    expect(coinTotals(items)).toEqual({ pp: 0, gp: 25, ep: 0, sp: 3, cp: 0 });
  });

  it("writes amounts from platinum down to copper, signed for changes", () => {
    expect(coinText(t, { cp: 5, gp: 15 })).toBe("15 gp 5 cp");
    expect(coinText(t, { sp: 8, pp: 1, gp: -1 }, true)).toBe("+1 pp -1 gp +8 sp");
    expect(coinText(t, {})).toBe("0 gp");
  });
});
