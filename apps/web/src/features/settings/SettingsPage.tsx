import { HOST_API_VERSION, type PluginBlock } from "@forge/plugin-api";
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Check, ChevronDown, ChevronUp, Download, FileJson, Package, Puzzle, Scale, Trash2, Wand2 } from "lucide-react";
import { motion } from "motion/react";
import { useRef, type ReactNode } from "react";
import { useCharacters } from "../../app/characters";
import { downloadJson } from "../../app/download";
import { host, useHostRevision } from "../../app/host";
import { useL, useT } from "../../app/i18n";
import { BASE_PACKS, LOCAL_PACK_ID, orderedPacks, removePackUndoable, useEngine, usePacks } from "../../app/packs";
import { useSettings } from "../../app/settings";
import { Button } from "../../ui/Button";
import { Chip } from "../../ui/Chip";
import { cn } from "../../ui/cn";
import { Switch } from "../../ui/Field";
import { JsonFileInput } from "../../ui/JsonFileInput";
import { Tabs } from "../../ui/Tabs";
import { Slot } from "../../app/slot";
import { importPackAsking } from "../library/transfer";
import { DataSection } from "./DataSection";
import { HouseRulesSection } from "./HouseRulesSection";
import { ImageApiSection } from "./ImageApiSection";

export function SettingsPage() {
  const t = useT();
  const l = useL();
  const s = useSettings();
  const navigate = useNavigate();
  useHostRevision();
  const themes = host.get("themes");
  const plugins = host.list();
  const packs = usePacks();
  const fileRef = useRef<HTMLInputElement>(null);
  const characters = useCharacters((x) => x.byId);
  const engine = useEngine();
  const ordered = orderedPacks(packs.packs);
  const blockedText = (b: PluginBlock, range: string) => {
    if (b.reason === "engine") return t("plugins.blocked.engine", { range, version: HOST_API_VERSION });
    const dep = plugins.find((x) => x.plugin.manifest.id === b.id)?.plugin.manifest.name;
    const name = dep ? l(dep, { mono: true }) : b.id;
    return b.reason === "missing" ? t("plugins.blocked.missing", { name }) : b.reason === "cycle" ? t("plugins.blocked.cycle", { name }) : t("plugins.blocked.requires", { name });
  };

  return (
    <div className="mx-auto min-h-dvh max-w-2xl px-4 pb-24 sm:px-6">
      <header className="safe-t sticky top-0 z-10 -mx-4 flex items-center gap-2 px-4 pt-4 pb-3 glass sm:-mx-6 sm:px-6">
        <Button variant="ghost" size="icon" onClick={() => navigate({ to: "/" })} aria-label={t("common.back")}>
          <ArrowLeft size={20} />
        </Button>
        <h1 className="font-display text-xl">{t("settings.title")}</h1>
      </header>

      <Section title={t("settings.language")}>
        <Tabs
          items={[
            { id: "zh", label: "中文" },
            { id: "en", label: "English" },
          ]}
          value={s.locale}
          onChange={(v) => s.set({ locale: v })}
        />
        <Switch checked={s.bilingual} onChange={(v) => s.set({ bilingual: v })} label={t("settings.bilingual")} hint={t("settings.bilingualHint")} />
        <Switch checked={s.autoTerms} onChange={(v) => s.set({ autoTerms: v })} label={t("settings.autoTerms")} hint={t("settings.autoTermsHint")} />
      </Section>

      <Section title={t("settings.theme")}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {themes.map((th) => {
            const active = th.id === s.theme;
            return (
              <motion.button
                key={th.id}
                whileTap={{ scale: 0.97 }}
                onClick={() => s.set({ theme: th.id })}
                className={cn("relative overflow-hidden rounded-2xl border p-3 text-left transition-colors", active ? "border-accent" : "border-line hover:border-line-strong")}
                style={{ background: th.tokens["--bg"] }}
              >
                <div className="flex gap-1.5">
                  {(th.swatch ?? []).map((c, i) => (
                    <span key={i} className="h-6 w-6 rounded-full border border-line-strong" style={{ background: c }} />
                  ))}
                </div>
                <div className="mt-3 text-sm font-medium" style={{ color: th.tokens["--ink"] }}>
                  {l(th.name, { mono: true })}
                </div>
                {active && (
                  <span className="absolute top-2.5 right-2.5 flex h-5 w-5 items-center justify-center rounded-full" style={{ background: th.tokens["--accent"], color: th.tokens["--accent-ink"] }}>
                    <Check size={13} strokeWidth={3} />
                  </span>
                )}
              </motion.button>
            );
          })}
        </div>
        <div className="mt-4">
          <div className="mb-2 text-sm text-ink-2">{t("settings.motion")}</div>
          <Tabs
            items={(["system", "full", "reduced"] as const).map((m) => ({ id: m, label: t(`settings.motionOpts.${m}`) }))}
            value={s.motion}
            onChange={(v) => s.set({ motion: v })}
          />
        </div>
        <Switch checked={s.art} onChange={(v) => s.set({ art: v })} label={t("settings.art")} hint={t("settings.artHint")} />
      </Section>

      <Section title={t("dice.title")}>
        <Switch checked={s.physicalDice} onChange={(v) => s.set({ physicalDice: v })} label={t("settings.physicalDice")} hint={t("settings.physicalDiceHint")} />
        <Switch checked={s.diceAnim} onChange={(v) => s.set({ diceAnim: v })} label={t("settings.diceAnim")} hint={t("settings.diceAnimHint")} />
        <Switch checked={s.sound} onChange={(v) => s.set({ sound: v })} label={t("settings.sound")} hint={t("settings.soundHint")} />
        <Switch checked={s.haptics} onChange={(v) => s.set({ haptics: v })} label={t("settings.haptics")} />
      </Section>

      <Section title={t("settings.imageApi")} icon={<Wand2 size={16} />}>
        <ImageApiSection />
      </Section>

      <Slot name="settings.section" />

      <Section title={t("houseRules.title")} icon={<Scale size={16} />}>
        <HouseRulesSection />
      </Section>

      <Section title={t("settings.packs")} icon={<Package size={16} />}>
        <p className="mb-3 text-xs text-ink-3">{t("homebrew.orderHint")}</p>
        <div className="space-y-2">
          {BASE_PACKS.map((p) => (
            <Row
              key={p.id}
              title={l(p.name)}
              meta={`${p.id} · v${p.version} · ${p.license ?? ""}`}
              badge={
                <div className="flex items-center gap-1">
                  <Chip tone="accent">{t("settings.builtin")}</Chip>
                  {/* the PHB translation is personal-use only: no one-click export to pass around */}
                  {p.id !== "phb-2024" && (
                    <Button variant="ghost" size="icon-sm" onClick={() => downloadJson(p, `${p.id}.json`)} aria-label={t("common.export")}>
                      <Download size={15} />
                    </Button>
                  )}
                </div>
              }
            />
          ))}
          {ordered.map((p, i) => {
            const st = engine.reg.statsOf(p.id);
            const isLocal = p.id === LOCAL_PACK_ID;
            const meta = [
              t("homebrew.entities", { n: p.pack.entities.length }),
              st?.overrides ? t("homebrew.overrides", { n: st.overrides }) : "",
              p.pack.patches?.length ? t("homebrew.patches", { n: p.pack.patches.length }) : "",
              st?.systemConfig ? t("homebrew.systemChanged") : "",
              st?.missingTargets.length ? t("homebrew.missing", { n: st.missingTargets.length }) : "",
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <Row
                key={p.id}
                title={l(p.pack.name)}
                meta={meta}
                badge={
                  <div className="flex items-center gap-0.5">
                    {!isLocal && (
                      <>
                        <Button variant="ghost" size="icon-sm" disabled={i === 0} onClick={() => void packs.move(p.id, -1)} aria-label={t("common.moveUp")}>
                          <ChevronUp size={15} />
                        </Button>
                        <Button variant="ghost" size="icon-sm" disabled={i >= ordered.length - (ordered.at(-1)?.id === LOCAL_PACK_ID ? 2 : 1)} onClick={() => void packs.move(p.id, 1)} aria-label={t("common.moveDown")}>
                          <ChevronDown size={15} />
                        </Button>
                      </>
                    )}
                    <Button variant="ghost" size="icon-sm" onClick={() => downloadJson(p.pack, `${p.id}.json`)} aria-label={t("common.export")}>
                      <Download size={15} />
                    </Button>
                    {!isLocal && (
                      <>
                        <Switch checked={p.enabled} onChange={(v) => void packs.save({ ...p, enabled: v })} label="" ariaLabel={t("homebrew.enabledFor", { name: l(p.pack.name) })} />
                        <Button variant="ghost" size="icon-sm" onClick={() => void removePackUndoable(p, l(p.pack.name))} aria-label={t("common.delete")}>
                          <Trash2 size={15} />
                        </Button>
                      </>
                    )}
                  </div>
                }
              />
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => fileRef.current?.click()}>
            <FileJson size={16} /> {t("settings.importPack")}
          </Button>
        </div>
        <JsonFileInput ref={fileRef} onFile={(f) => importPackAsking(f, s.locale)} />
      </Section>

      <Section title={t("settings.plugins")} icon={<Puzzle size={16} />}>
        <div className="space-y-2">
          {plugins.map(({ plugin, enabled, blocked }) => (
            <Row
              key={plugin.manifest.id}
              title={l(plugin.manifest.name)}
              meta={plugin.manifest.description ? `${l(plugin.manifest.description, { mono: true })} · v${plugin.manifest.version}` : `${plugin.manifest.id} · v${plugin.manifest.version}`}
              note={blocked && blockedText(blocked, plugin.manifest.engine)}
              badge={
                plugin.manifest.builtin && plugin.manifest.kind === "data" ? (
                  <Chip tone="accent">{t("settings.builtin")}</Chip>
                ) : (
                  <Switch
                    checked={enabled}
                    disabled={!!blocked}
                    onChange={(v) => {
                      if (v) host.enable(plugin.manifest.id);
                      else host.disable(plugin.manifest.id);
                      // the host turns requirements on and dependents off along with it
                      const off = new Set(s.disabledPlugins);
                      for (const x of host.list()) {
                        if (x.enabled) off.delete(x.plugin.manifest.id);
                        else if (!x.blocked) off.add(x.plugin.manifest.id);
                      }
                      s.set({ disabledPlugins: [...off] });
                    }}
                    label=""
                    ariaLabel={t("homebrew.enabledFor", { name: l(plugin.manifest.name) })}
                  />
                )
              }
            />
          ))}
        </div>
      </Section>

      <Section title={t("settings.data")}>
        <DataSection count={Object.keys(characters).length} packCount={packs.packs.length} />
      </Section>

      <Section title={t("settings.attribution")}>
        {BASE_PACKS.map((p) => (
          <p key={p.id} className="text-xs leading-relaxed text-ink-3">
            {l(p.attribution, { mono: true })}
          </p>
        ))}
      </Section>
    </div>
  );
}

function Section({ title, icon, children }: { title: ReactNode; icon?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-7">
      <h2 className="mb-3 flex items-center gap-2 text-xs font-semibold tracking-[0.12em] text-ink-3 uppercase">
        {icon}
        {title}
      </h2>
      <div className="card p-4">{children}</div>
    </section>
  );
}

function Row({ title, meta, note, badge }: { title: ReactNode; meta?: ReactNode; note?: ReactNode; badge?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-surface/60 px-3 py-2">
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium text-ink">{title}</div>
        {meta && <div className="truncate text-xs text-ink-3">{meta}</div>}
        {note && <div className="mt-0.5 text-xs text-warn">{note}</div>}
      </div>
      {badge}
    </div>
  );
}
