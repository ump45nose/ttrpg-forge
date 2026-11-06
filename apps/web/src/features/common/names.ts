import { keyName, type Ability, type Activation, type ProficiencyKind } from "@forge/core";
import { useMemo } from "react";
import { useL, useT } from "../../app/i18n";
import { useEngine } from "../../app/packs";

/** Display names for ids, keys and enums in the current locale. */
export function useNames() {
  const t = useT();
  const l = useL();
  const engine = useEngine();
  return useMemo(
    () => ({
      entity: (id: string | undefined, mono = false) => (id ? l(engine.reg.get(id)?.name ?? id, { mono }) : ""),
      prof: (kind: string, key: string) => (kind === "save" ? t(`ability.${key}`) : l(keyName(engine.reg, undefined, kind, key), { mono: true })),
      ability: (a: Ability) => t(`ability.${a}`),
      abbr: (a: Ability) => t(`abbr.${a}`),
      damage: (d: string) => t(`damage.${d}`, { defaultValue: d }),
      activation: (a: Activation) => t(`activation.${a}`),
      profKind: (k: ProficiencyKind) => t(`profKind.${k}`),
      l,
      t,
      engine,
    }),
    [t, l, engine],
  );
}
