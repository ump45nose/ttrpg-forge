import { hpCurrent, roll, type Character } from "@forge/core";
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Brain, Check, ChevronLeft, ChevronRight, Dices, Flag, Heart, Shield, Skull, Swords, UserPlus } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ulid } from "ulid";
import { useCharacters } from "../../app/characters";
import { useL, useT } from "../../app/i18n";
import { useEngine } from "../../app/packs";
import { useSettings } from "../../app/settings";
import { ConcentrationCheck } from "../../features/sheet/Vitals";
import { HpSheet } from "../../features/sheet/HpSheet";
import { PlayProvider, usePlay } from "../../features/sheet/play";
import { d20, edge, effectName, groupEffects } from "../../features/sheet/util";
import { Button } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { confirmDialog } from "../../ui/Confirm";
import { Input, Label } from "../../ui/Field";
import { Portrait } from "../../ui/Portrait";
import { Sheet } from "../../ui/Sheet";
import { toast } from "../../ui/Toast";
import { EMPTY, inOrder, numbered, rollMissing, step, without, type Combatant } from "./order";
import { useEncounter } from "./store";

type Open = { kind: "monster"; id?: string } | { kind: "characters" } | null;

export function EncounterPage() {
  const t = useT();
  const navigate = useNavigate();
  const engine = useEngine();
  const byId = useCharacters((s) => s.byId);
  const physical = useSettings((s) => s.physicalDice);
  const { list, turn, round, change } = useEncounter();
  const [open, setOpen] = useState<Open>(null);

  // characters deleted from the library leave the fight
  useEffect(() => change((e) => without(e, new Set(e.list.filter((c) => c.characterId && !byId[c.characterId]).map((c) => c.id)))), [byId, change]);

  const order = useMemo(() => inOrder(list), [list]);
  const nameOf = (c: Combatant | undefined) => (c?.characterId ? byId[c.characterId]?.name : c?.name) ?? "";
  const current = order.find((c) => c.id === turn);
  // with real dice on the table, players roll their own
  const toRoll = list.filter((c) => c.init === null && !(physical && c.kind === "character"));

  const rollAll = () =>
    change((e) => {
      const rolled = rollMissing(e.list.filter((c) => toRoll.some((x) => x.id === c.id) || c.init !== null), (c) => {
        const pc = c.characterId ? byId[c.characterId] : undefined;
        if (!pc) return roll(d20(c.bonus)).total;
        const { sheet } = engine.play(pc);
        return roll(d20(sheet.initiative), edge(sheet, "initiative")).total;
      });
      const init = new Map(rolled.map((c) => [c.id, c.init]));
      return { ...e, list: e.list.map((c) => ({ ...c, init: init.get(c.id) ?? c.init })) };
    });

  const end = async () => {
    if (!(await confirmDialog({ title: t("encounter.endTitle"), body: t("encounter.endBody"), confirmLabel: t("encounter.end"), tone: "danger" }))) return;
    change(() => EMPTY);
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl flex-col px-4 sm:px-6">
      <header className="sticky top-0 z-10 -mx-4 flex items-center gap-2 px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-3 glass sm:-mx-6 sm:px-6">
        <Button variant="ghost" size="icon" onClick={() => (history.length > 1 ? history.back() : navigate({ to: "/" }))} aria-label={t("common.back")}>
          <ArrowLeft size={20} />
        </Button>
        <Swords size={20} className="text-accent" />
        <h1 className="min-w-0 flex-1 truncate font-display text-xl">{t("encounter.title")}</h1>
        {turn && <span className="tnum shrink-0 rounded-full border border-accent/40 bg-accent/10 px-3 py-1 text-sm text-accent">{t("sheet.combat.round", { n: round })}</span>}
        {list.length > 0 && (
          <Button variant="ghost" size="icon" onClick={() => void end()} aria-label={t("encounter.end")} title={t("encounter.end")}>
            <Flag size={18} />
          </Button>
        )}
      </header>

      <div className="flex-1 py-4">
        <div className="mb-3 flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setOpen({ kind: "characters" })}>
            <UserPlus size={15} /> {t("encounter.addCharacters")}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setOpen({ kind: "monster" })}>
            <Skull size={15} /> {t("encounter.addMonster")}
          </Button>
          {toRoll.length > 0 && (
            <Button size="sm" variant="primary" onClick={rollAll}>
              <Dices size={15} /> {t(physical ? "encounter.rollMonsters" : "encounter.rollAll", { n: toRoll.length })}
            </Button>
          )}
        </div>
        {!list.length && <p className="px-4 py-14 text-center text-sm leading-relaxed text-ink-2">{t("encounter.empty")}</p>}
        <ol className="space-y-2" aria-label={t("encounter.order")}>
          {order.map((c) => {
            const pc = c.characterId ? byId[c.characterId] : undefined;
            if (c.kind === "character" && !pc) return null;
            return (
              <Row key={c.id} c={c} name={nameOf(c)} active={c.id === turn}>
                {pc ? (
                  <PlayProvider character={pc}>
                    <CharacterCells />
                  </PlayProvider>
                ) : (
                  <MonsterCells c={c} onEdit={() => setOpen({ kind: "monster", id: c.id })} />
                )}
              </Row>
            );
          })}
        </ol>
        {list.length > 0 && <p className="mt-4 text-xs leading-relaxed text-ink-3">{t("encounter.hint")}</p>}
      </div>

      {list.length > 0 && (
        <footer className="sticky bottom-0 z-10 -mx-4 flex items-center gap-2 border-t border-line px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] glass sm:-mx-6 sm:px-6">
          {turn && (
            <Button size="lg" className="px-3!" onClick={() => change((e) => step(e, -1))} aria-label={t("encounter.previous")} title={t("encounter.previous")}>
              <ChevronLeft size={20} />
            </Button>
          )}
          <div className="min-w-0 flex-1">
            {current ? (
              <>
                <div className="text-[11px] text-ink-3">{t("encounter.now")}</div>
                <div className="truncate font-display text-lg text-ink">{nameOf(current)}</div>
              </>
            ) : (
              list.some((c) => c.init === null) && <div className="text-xs text-ink-3">{t("encounter.missing")}</div>
            )}
          </div>
          <Button variant="primary" size="lg" onClick={() => change((e) => step(e, 1))}>
            {t(turn ? "encounter.next" : "sheet.combat.start")} <ChevronRight size={18} />
          </Button>
        </footer>
      )}

      <CharacterPicker open={open?.kind === "characters"} onClose={() => setOpen(null)} />
      <MonsterForm open={open?.kind === "monster"} id={open?.kind === "monster" ? open.id : undefined} onClose={() => setOpen(null)} />
    </div>
  );
}

function Row({ c, name, active, children }: { c: Combatant; name: string; active: boolean; children: ReactNode }) {
  const t = useT();
  const patch = useEncounter((s) => s.patch);
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [active]);
  return (
    <motion.li
      ref={ref}
      layout="position"
      aria-current={active ? "step" : undefined}
      className={cn("scroll-my-24 rounded-2xl border bg-surface/70 p-2.5 transition-colors", active ? "border-accent/70 bg-accent/8 shadow-float" : "border-line")}
    >
      <div className="flex items-center gap-2.5">
        <InitField value={c.init} label={t("encounter.initOf", { name })} onChange={(init) => patch(c.id, { init })} />
        {children}
      </div>
    </motion.li>
  );
}

/** Typed freely, taken over on blur or Enter: the row would jump away mid-number otherwise. */
function InitField({ value, label, onChange }: { value: number | null; label: string; onChange: (v: number | null) => void }) {
  const [text, setText] = useState<string>();
  const done = () => {
    if (text === undefined) return;
    const n = Number.parseInt(text, 10);
    onChange(Number.isNaN(n) ? null : n);
    setText(undefined);
  };
  return (
    <Input
      inputMode="numeric"
      aria-label={label}
      placeholder="–"
      value={text ?? value ?? ""}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setText(signedDigits(e.target.value))}
      onBlur={done}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      className="tnum w-12! shrink-0 px-0! text-center font-display text-lg"
    />
  );
}

function CharacterCells() {
  const t = useT();
  const l = useL();
  const navigate = useNavigate();
  const { character, sheet, state, engine, conCheck, push } = usePlay();
  const [open, setOpen] = useState(false);
  const before = useRef<string>(undefined);
  const hp = hpCurrent(state, sheet);
  const toggle = (o: boolean) => {
    const last = useCharacters.getState().byId[character.id]?.play.at(-1);
    if (o) before.current = last?.id;
    else if (last && last.id !== before.current && (last.type === "hp.damage" || last.type === "hp.heal" || last.type === "hp.temp")) {
      const what = t(`sheet.hpDialog.${last.type === "hp.damage" ? "damage" : last.type === "hp.heal" ? "heal" : "temp"}`);
      toast({ content: `${character.name} · ${what} ${last.amount}`, action: { label: t("common.undo"), run: () => push({ type: "revert", target: last.id }) } }, 5000);
    }
    setOpen(o);
  };
  const effects = groupEffects(state.effects).map((g) => l(effectName(engine, sheet, g.effect), { mono: true }) + (g.count > 1 ? ` ${g.count}` : ""));
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-2.5">
        <button type="button" className="flex min-w-0 flex-1 items-center gap-2.5 text-left" onClick={() => navigate({ to: "/c/$id", params: { id: character.id } })} aria-label={t("encounter.openSheet", { name: character.name })}>
          <Portrait character={character} speciesId={character.build.speciesId} size={36} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium text-ink">{character.name}</span>
            <Facts ac={sheet.ac} note={effects.join(t("common.listSep"))} icon={state.concentration ? <Brain size={11} className="text-magic" /> : undefined} />
          </span>
        </button>
        <HpButton name={character.name} hp={hp} max={sheet.hpMax} temp={state.temp} down={state.deathSaves.failure >= 3 ? t("sheet.dead") : state.deathSaves.success >= 3 ? t("sheet.stable") : t("sheet.dying")} onClick={() => toggle(true)} />
      </div>
      {conCheck !== null && state.concentration && (
        <div className="mt-2">
          <ConcentrationCheck />
        </div>
      )}
      <HpSheet open={open} onOpenChange={toggle} title={character.name} />
    </div>
  );
}

function MonsterCells({ c, onEdit }: { c: Combatant; onEdit: () => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const dead = c.hp <= 0;
  return (
    <>
      <button type="button" className={cn("flex min-w-0 flex-1 items-center gap-2.5 text-left", dead && "opacity-50")} onClick={onEdit} aria-label={t("encounter.editOf", { name: c.name })}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-bad/30 bg-bad/10 text-bad">
          <Skull size={17} />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate font-medium text-ink", dead && "line-through")}>{c.name}</span>
          <Facts ac={c.ac} note={c.note} />
        </span>
      </button>
      <HpButton name={c.name} hp={c.hp} max={c.max} down={t("encounter.defeated")} onClick={() => setOpen(true)} />
      <MonsterHp c={c} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function Facts({ ac, note, icon }: { ac?: number; note?: string; icon?: ReactNode }) {
  const t = useT();
  return (
    <span className="flex items-center gap-2 text-xs text-ink-3">
      {ac !== undefined && (
        <span className="tnum flex shrink-0 items-center gap-0.5" title={t("sheet.ac")}>
          <Shield size={11} /> {ac}
        </span>
      )}
      {icon}
      {note && <span className="truncate text-warn">{note}</span>}
    </span>
  );
}

function HpButton({ name, hp, max, temp = 0, down, onClick }: { name: string; hp: number; max: number; temp?: number; down: string; onClick: () => void }) {
  const t = useT();
  const pct = max ? hp / max : 0;
  return (
    <button type="button" onClick={onClick} aria-label={t("encounter.hpOf", { name, hp, max })} className="w-22 shrink-0 rounded-xl border border-line bg-surface px-2 py-1.5 transition-colors hover:border-line-strong">
      <span className="flex items-baseline justify-center gap-1">
        {hp > 0 ? (
          <>
            <Heart size={11} className="self-center text-hp" />
            <span className={cn("tnum font-display text-lg leading-none", pct <= 0.25 ? "text-bad" : pct <= 0.5 ? "text-warn" : "text-ink")}>{hp}</span>
            <span className="tnum text-xs text-ink-3">/{max}</span>
            {temp > 0 && <span className="tnum text-xs text-temp">+{temp}</span>}
          </>
        ) : (
          <span className="text-sm leading-[18px] text-bad">{down}</span>
        )}
      </span>
      <span className="mt-1 block h-1 overflow-hidden rounded-full bg-surface-3">
        <span className="block h-full rounded-full bg-hp transition-[width] duration-300" style={{ width: `${Math.max(0, pct) * 100}%` }} />
      </span>
    </button>
  );
}

const QUICK = [1, 5, 10];
/** What a number field keeps of what is typed; Chinese input methods may type １５ for 15. */
const digits = (s: string, len = 4) => s.normalize("NFKC").replace(/\D/g, "").slice(0, len);
const signedDigits = (s: string) => s.normalize("NFKC").replace(/[^\d+-]/g, "").slice(0, 3);

/** Damage and healing for a monster, one number and two buttons. */
function MonsterHp({ c, open, onClose }: { c: Combatant; open: boolean; onClose: () => void }) {
  const t = useT();
  const { change, patch } = useEncounter();
  const [value, setValue] = useState("");
  useEffect(() => {
    if (open) setValue("");
  }, [open]);
  const amount = Number(value) || 0;
  const apply = (sign: 1 | -1) => {
    if (!amount || !open) return;
    const hp = Math.min(c.max, Math.max(0, c.hp + sign * amount));
    patch(c.id, { hp });
    const what = hp ? `${t(sign < 0 ? "sheet.hpDialog.damage" : "sheet.hpDialog.heal")} ${amount}` : t("encounter.defeated");
    toast({ content: `${c.name} · ${what}`, action: { label: t("common.undo"), run: () => change((e) => ({ ...e, list: e.list.map((x) => (x.id === c.id ? { ...x, hp: Math.min(x.max, Math.max(0, x.hp - (hp - c.hp))) } : x)) })) } }, 5000);
    onClose();
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={c.name}
      description={`${t("sheet.hp")} ${c.hp}/${c.max}`}
      width="sm"
      footer={
        <div className="flex gap-2">
          <Button size="lg" className="flex-1" disabled={!amount} onClick={() => apply(1)}>
            {t("sheet.hpDialog.heal")}
          </Button>
          <Button size="lg" variant="danger" className="flex-[2]" disabled={!amount} onClick={() => apply(-1)}>
            {t("sheet.hpDialog.damage")} {amount || ""}
          </Button>
        </div>
      }
    >
      <Input
        autoFocus
        inputMode="numeric"
        placeholder="0"
        value={value}
        onChange={(e) => setValue(digits(e.target.value))}
        onKeyDown={(e) => e.key === "Enter" && apply(-1)}
        className="tnum h-14 text-center font-display text-3xl"
        aria-label={t("sheet.hpDialog.amount")}
      />
      <div className="mt-3 flex gap-1.5">
        {QUICK.map((q) => (
          <Button key={q} size="sm" className="flex-1" onClick={() => setValue(digits(String(amount + q)))}>
            +{q}
          </Button>
        ))}
      </div>
    </Sheet>
  );
}

/** Adds monsters, or edits one (`id`). */
function MonsterForm({ open, id, onClose }: { open: boolean; id?: string; onClose: () => void }) {
  const t = useT();
  const { change, patch } = useEncounter();
  const [f, setF] = useState({ name: "", max: "", ac: "", bonus: "", count: "1", note: "" });
  useEffect(() => {
    if (!open) return;
    const c = useEncounter.getState().list.find((x) => x.id === id);
    setF({ name: c?.name ?? "", max: c ? String(c.max) : "", ac: c?.ac === undefined ? "" : String(c.ac), bonus: c?.bonus ? String(c.bonus) : "", count: "1", note: c?.note ?? "" });
  }, [open, id]);
  const max = Number(f.max) || 0;
  const name = f.name.trim();
  const ready = !!name && max > 0;

  const save = () => {
    if (!ready || !open) return;
    const shared = { max, ac: f.ac ? Number(f.ac) : undefined, bonus: Number.parseInt(f.bonus, 10) || 0, note: f.note.trim() || undefined };
    if (id) {
      const was = useEncounter.getState().list.find((c) => c.id === id);
      // a corrected maximum keeps the damage already taken
      patch(id, { ...shared, name, hp: Math.min(max, Math.max(0, (was?.hp ?? max) + max - (was?.max ?? max))) });
    } else {
      const group = ulid();
      change((e) => ({ ...e, list: [...e.list, ...numbered(e.list, name, Math.max(1, Number(f.count) || 1)).map((n): Combatant => ({ ...shared, id: ulid(), kind: "monster", name: n, init: null, group, hp: max }))] }));
    }
    onClose();
  };
  const remove = () => {
    const { list } = useEncounter.getState();
    const at = list.findIndex((c) => c.id === id);
    const gone = list[at];
    if (!gone) return onClose();
    change((e) => without(e, new Set([gone.id])));
    toast({ content: t("encounter.removed", { name: gone.name }), action: { label: t("common.undo"), run: () => change((e) => ({ ...e, list: e.list.toSpliced(at, 0, gone) })) } }, 5000);
    onClose();
  };
  const field = (key: keyof typeof f, label: string, clean: (s: string) => string = (s) => digits(s)) => (
    <label className="block min-w-0">
      <Label>{label}</Label>
      <Input inputMode="numeric" value={f[key]} onChange={(e) => setF({ ...f, [key]: clean(e.target.value) })} className="tnum" />
    </label>
  );

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t(id ? "encounter.editMonster" : "encounter.addMonster")}
      width="sm"
      footer={
        <div className="flex gap-2">
          {id && (
            <Button size="lg" variant="danger" onClick={remove}>
              {t("common.remove")}
            </Button>
          )}
          <Button size="lg" variant="primary" className="flex-1" disabled={!ready} onClick={save}>
            {t(id ? "common.save" : "encounter.add")}
          </Button>
        </div>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label className="block">
          <Label>{t("encounter.name")}</Label>
          <Input autoFocus={!id} value={f.name} maxLength={40} placeholder={t("encounter.namePlaceholder")} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          {field("max", t("encounter.maxHp"))}
          {field("ac", t("sheet.ac"), (s) => digits(s, 2))}
          {field("bonus", t("encounter.bonus"), signedDigits)}
          {!id && field("count", t("encounter.count"), (s) => digits(s, 2))}
        </div>
        <label className="block">
          <Label>{t("encounter.note")}</Label>
          <Input value={f.note} maxLength={60} placeholder={t("encounter.notePlaceholder")} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </label>
        {/* Enter submits from any field */}
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

/** Ticks characters in and out of the fight. */
function CharacterPicker({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const byId = useCharacters((s) => s.byId);
  const { list, change } = useEncounter();
  const all = useMemo(() => Object.values(byId).sort((a, b) => b.updatedAt - a.updatedAt), [byId]);
  const toggle = (c: Character) =>
    change((e) => {
      const at = e.list.find((x) => x.characterId === c.id);
      if (at) return without(e, new Set([at.id]));
      return { ...e, list: [...e.list, { id: ulid(), kind: "character", characterId: c.id, name: c.name, init: null, bonus: 0, hp: 0, max: 0 }] };
    });
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("encounter.addCharacters")}
      width="sm"
      footer={
        <Button size="lg" variant="primary" className="w-full" onClick={onClose}>
          {t("encounter.done")}
        </Button>
      }
    >
      {!all.length && <p className="py-8 text-center text-sm text-ink-3">{t("encounter.noCharacters")}</p>}
      <div className="space-y-2">
        {all.map((c) => {
          const on = list.some((x) => x.characterId === c.id);
          // no class yet: no hit points to track
          const blank = !c.build.levels.length;
          return (
            <button key={c.id} type="button" role="checkbox" aria-checked={on} aria-label={c.name} disabled={blank} onClick={() => toggle(c)} className={cn("flex w-full items-center gap-3 rounded-2xl border p-2.5 text-left transition-colors disabled:opacity-50", on ? "border-accent/60 bg-accent/10" : "border-line hover:border-line-strong")}>
              <Portrait character={c} speciesId={c.build.speciesId} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-ink">{c.name}</span>
                {blank && <span className="block text-xs text-ink-3">{t("encounter.noClass")}</span>}
              </span>
              <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full border", on ? "border-accent bg-accent text-accent-ink" : "border-line-strong")}>{on && <Check size={14} />}</span>
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}
