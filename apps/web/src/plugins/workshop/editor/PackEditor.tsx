import { DND5E_2024, parseRulePack, type RulePack, type SystemConfig } from "@forge/core";
import { TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useL, useT } from "../../../app/i18n";
import type { StoredPack } from "../../../app/db";
import { useEngine, usePacks } from "../../../app/packs";
import { Button } from "../../../ui/Button";
import { Input, Label } from "../../../ui/Field";
import { Sheet } from "../../../ui/Sheet";
import { Tabs } from "../../../ui/Tabs";
import { toast } from "../../../ui/Toast";
import { checkUserPack } from "./check";
import { useLocale } from "./fields";
import { JsonEditor, useJsonGuard } from "./JsonEditor";
import { useCheckToasts } from "./shared";
import { L, numInput, parseStandardArray, plain, setL } from "./templates";
import { confirmDialog } from "../../../ui/Confirm";

/** Edit a user pack: common house-rule numbers as a form, anything else as JSON. */
/** `mine` (edited from `base`) on top of `theirs`: whatever `mine` left alone comes from `theirs`. */
function rebase(base: RulePack, mine: RulePack, theirs: RulePack): RulePack {
  const inBase = new Map(base.entities.map((e) => [e.id, e]));
  const inMine = new Map(mine.entities.map((e) => [e.id, e]));
  const inTheirs = new Set(theirs.entities.map((e) => e.id));
  const kept = theirs.entities.flatMap((e) => {
    const own = inMine.get(e.id);
    if (!own) return inBase.has(e.id) ? [] : [e];
    return [own === inBase.get(e.id) ? e : own];
  });
  const added = mine.entities.filter((e) => !inTheirs.has(e.id) && e !== inBase.get(e.id));
  const edited = Object.fromEntries(Object.entries(mine).filter(([k, v]) => v !== base[k as keyof RulePack]));
  return { ...theirs, ...edited, entities: [...kept, ...added] };
}

export function PackEditor({ stored, onClose }: { stored: StoredPack | undefined; onClose: () => void }) {
  const t = useT();
  const l = useL();
  const save = usePacks((s) => s.save);
  const engine = useEngine();
  const sys = engine.reg.system;
  const checks = useCheckToasts();
  const locale = useLocale();
  const [tab, setTab] = useState<"rules" | "json">("rules");
  const [draft, setDraft] = useState<RulePack | undefined>(stored?.pack);
  const guard = useJsonGuard();
  // the standard array as typed can't be used: it is left as it was, and saving waits for a fix
  const [arrayBad, setArrayBad] = useState(false);
  const base = useRef(stored);
  useEffect(() => {
    const was = base.current;
    base.current = stored;
    // saved from another window while this one has unsaved edits: keep them, and take in the rest
    if (was && stored && was.id === stored.id && draft && (draft !== was.pack || guard.draft !== null)) return setDraft(rebase(was.pack, draft, stored.pack));
    setDraft(stored?.pack);
    guard.reset();
    setArrayBad(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stored]);
  if (!stored || !draft) return <Sheet open={false} onOpenChange={onClose}>{null}</Sheet>;

  const cfg = draft.systemConfig ?? {};
  const setCfg = (patch: SystemConfig) => (guard.setDraft(null), setDraft({ ...draft, systemConfig: mergeConfig(cfg, patch) }));

  return (
    <Sheet
      open
      onOpenChange={async (o) => {
        if (o) return;
        if (guard.invalid && !(await confirmDialog({ title: t("workshop.discardInvalid"), confirmLabel: t("workshop.discard"), tone: "danger" }))) return;
        if (!guard.invalid && draft !== stored.pack && !(await confirmDialog({ title: t("workshop.discardChanges"), confirmLabel: t("workshop.discard"), tone: "danger" }))) return;
        onClose();
      }}
      title={l(draft.name)}
      description={`${draft.id} · ${t("homebrew.entities", { n: draft.entities.length })} · ${t("homebrew.patches", { n: draft.patches?.length ?? 0 })}`}
      width="lg"
      footer={
        <>
        {guard.invalid && (
          <p role="alert" className="mb-2 flex items-center gap-1.5 text-xs text-bad">
            <TriangleAlert size={13} className="shrink-0" /> {t("workshop.fixJsonFirst")}
          </p>
        )}
        <Button
          variant="primary"
          size="lg"
          className="w-full"
          disabled={guard.invalid || arrayBad}
          onClick={async () => {
            const r = parseRulePack(draft);
            if (!r.ok) return toast({ content: r.errors[0], tone: "bad" }, 6000);
            const c = checkUserPack(r.value, stored.pack, engine.reg.packs);
            if (checks.blocked(c)) return;
            await save({ ...stored, pack: draft });
            checks.saved(l(draft.name, { mono: true }), c);
            onClose();
          }}
        >
          {t("common.save")}
        </Button>
        </>
      }
    >
      <Tabs
        className="mb-4"
        items={[{ id: "rules", label: t("homebrew.rulesTab") }, { id: "json", label: "JSON" }]}
        value={tab}
        onChange={(v) => {
          // the standard array input goes away, and comes back showing the value in effect
          setArrayBad(false);
          setTab(v);
        }}
      />
      {tab === "rules" ? (
        <div className="space-y-5">
          <div>
            <Label>{t("homebrew.packName")}</Label>
            <Input value={plain(draft.name, locale)} onChange={(e) => (guard.setDraft(null), setDraft({ ...draft, name: setL(draft.name, locale, e.target.value) ?? L("") }))} />
          </div>
          <p className="text-xs text-ink-3">{t("homebrew.rulesHint")}</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <NumField label={t("homebrew.maxLevel")} value={cfg.maxLevel} placeholder={sys.maxLevel} min={1} max={30} onChange={(v) => setCfg({ maxLevel: v })} />
            <NumField label={t("homebrew.abilityCap")} value={cfg.abilityCap} placeholder={sys.abilityCap} min={1} max={30} onChange={(v) => setCfg({ abilityCap: v })} />
            <NumField label={t("homebrew.pointBudget")} value={cfg.pointBuy?.budget} placeholder={DND5E_2024.pointBuy.budget} min={0} max={99} onChange={(v) => setCfg({ pointBuy: { budget: v } })} />
            <NumField label={t("homebrew.pointMin")} value={cfg.pointBuy?.min} placeholder={DND5E_2024.pointBuy.min} min={1} max={30} onChange={(v) => setCfg({ pointBuy: { min: v } })} />
            <NumField label={t("homebrew.pointMax")} value={cfg.pointBuy?.max} placeholder={DND5E_2024.pointBuy.max} min={1} max={30} onChange={(v) => setCfg({ pointBuy: { max: v } })} />
          </div>
          <div>
            <Label>{t("homebrew.standardArray")}</Label>
            <Input
              placeholder={DND5E_2024.standardArray.join(", ")}
              defaultValue={cfg.standardArray?.join(", ") ?? ""}
              aria-invalid={arrayBad || undefined}
              onBlur={(e) => {
                const arr = parseStandardArray(e.target.value);
                setArrayBad(arr === null);
                if (arr !== null && JSON.stringify(arr) !== JSON.stringify(cfg.standardArray)) setCfg({ standardArray: arr });
              }}
            />
            {arrayBad && (
              <p role="alert" className="mt-1.5 flex items-center gap-1.5 text-xs text-bad">
                <TriangleAlert size={13} className="shrink-0" /> {t("homebrew.standardArrayInvalid")}
              </p>
            )}
          </div>
          <div>
            <Label>{t("homebrew.hpLevelUp")}</Label>
            <Tabs
              size="sm"
              items={[
                { id: "average", label: t("homebrew.hpAverage") },
                { id: "max", label: t("homebrew.hpMax") },
              ]}
              value={cfg.hp?.levelUp ?? "average"}
              onChange={(v) => setCfg({ hp: { levelUp: v } })}
            />
          </div>
        </div>
      ) : (
        <JsonEditor value={draft} draft={guard.draft ?? undefined} onDraft={guard.setDraft} validate={parseRulePack} onValid={(p) => setDraft({ ...p, id: stored.pack.id })} rows={22} />
      )}
    </Sheet>
  );
}

function NumField({ label, value, placeholder, min, max, onChange }: { label: string; value: number | undefined; placeholder: number; min: number; max: number; onChange: (v: number | undefined) => void }) {
  return (
    <div>
      <Label>{label}</Label>
      <Input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value ?? ""}
        placeholder={String(placeholder)}
        onChange={(e) => {
          const n = numInput(e.target.value, min, max);
          if (n !== null) onChange(n);
        }}
      />
    </div>
  );
}

/** Like a deep merge, but `undefined` clears a field and empty objects disappear. */
function mergeConfig(base: Record<string, unknown>, patch: Record<string, unknown>): SystemConfig {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const merged = mergeConfig((out[k] as Record<string, unknown>) ?? {}, v as Record<string, unknown>);
      if (Object.keys(merged).length) out[k] = merged;
      else delete out[k];
    } else if (v === undefined || (typeof v === "number" && Number.isNaN(v))) delete out[k];
    else out[k] = v;
  }
  return out as SystemConfig;
}
