import type { Coin, Currency, ItemView } from "@forge/core";
import type { useT } from "../../app/i18n";

export const COIN_ORDER: Coin[] = ["pp", "gp", "ep", "sp", "cp"];
export const isCoinItem = (id: string) => COIN_ORDER.some((c) => id === `item:${c}`);

/** Coins carried as items (a starting kit's 15 gp). */
export const itemCoins = (items: ItemView[], c: Coin) => items.filter((i) => i.item === `item:${c}`).reduce((s, i) => s + i.qty, 0);

/** Coins on hand: coin items plus the build's currency (everything gained, spent or typed in since). */
export const coinTotals = (items: ItemView[], currency: Currency = {}): Record<Coin, number> =>
  Object.fromEntries(COIN_ORDER.map((c) => [c, itemCoins(items, c) + (currency[c] ?? 0)])) as Record<Coin, number>;

/** "−1 金币 +8 银币", or unsigned "15 金币 5 银币". */
export function coinText(t: ReturnType<typeof useT>, c: Currency, signed = false): string {
  const parts = COIN_ORDER.filter((k) => c[k]).map((k) => `${signed && c[k]! > 0 ? "+" : ""}${c[k]} ${t(`coin.${k}`)}`);
  return parts.length ? parts.join(" ") : `0 ${t("coin.gp")}`;
}
