import type { LocalizedText, RulePack } from "@forge/core";

/**
 * Plugin contract. The app shell is a host: rule packs, themes, art, sounds
 * and UI in named slots register through these contribution points.
 *
 * UI components are typed as `C` so this package stays framework-agnostic;
 * the web app instantiates it with React's ComponentType.
 */

export type PluginKind = "data" | "presentation" | "logic" | "ui";

export interface PluginManifest {
  id: string;
  version: string;
  name: LocalizedText;
  description?: LocalizedText;
  /** Semver range of HOST_API_VERSION this plugin works with (see `satisfies`); outside it, the plugin stays off. */
  engine: string;
  kind: PluginKind;
  /** Built-in plugins can't be removed, only disabled. */
  builtin?: boolean;
  /** Plugins this one needs: enabling it enables them first, disabling one disables it, and it stays off while one is missing or blocked. */
  requires?: string[];
}

export interface ThemeTokens {
  [cssVar: `--${string}`]: string;
}

export interface ThemeDef {
  id: string;
  name: LocalizedText;
  scheme: "dark" | "light";
  tokens: ThemeTokens;
  /** Optional preview swatch colours for the settings picker. */
  swatch?: string[];
}

export interface SlotContribution<C> {
  id: string;
  /** Where it renders, e.g. "app.page", "settings.section", "sheet.panel". */
  slot: string;
  order?: number;
  title?: LocalizedText;
  icon?: string;
  component: C;
}

export interface ArtImage {
  /** Path without extension, relative to the app root; `.webp` is large, `.sm.webp` the thumbnail. */
  src: string;
  /** Pixel size of the original, for aspect ratio. */
  w: number;
  h: number;
  /** Content version, appended as `?v=` so caches pick up re-painted images. */
  v?: string;
  /** Focal point (0–1) used when the image is cropped; defaults to the upper middle. */
  focus?: [number, number];
}

/** Illustrations keyed by entity id ("class:wizard") or a named slot ("scene:campfire"). */
export interface ArtPack {
  id: string;
  name: LocalizedText;
  images: Record<string, ArtImage>;
  credit?: LocalizedText;
}

/** Built-in feedback sounds an app may replace: dice rolling / landing, crit, fumble, healing, damage. */
export type SoundCue = "roll" | "land" | "crit" | "fumble" | "heal" | "hurt";

/** Replacements for feedback cues (audio URLs or data URLs). Later packs win; the player's own sounds win over all. */
export interface SoundPack {
  id: string;
  name: LocalizedText;
  cues: Partial<Record<SoundCue, string>>;
  credit?: LocalizedText;
}

export interface Contributions<C> {
  rulePacks?: RulePack[];
  themes?: ThemeDef[];
  /** Later packs override earlier ones per id; missing ids fall back to generated emblems. */
  art?: ArtPack[];
  sounds?: SoundPack[];
  slots?: SlotContribution<C>[];
}

export interface Plugin<C = unknown> {
  manifest: PluginManifest;
  contributes?: Contributions<C>;
  /** Imperative setup: subscribe to host events, register late contributions. */
  setup?(host: PluginHostApi<C>): void | (() => void);
}

/* ───────────────────────── host events ───────────────────────── */

export interface HostEvents {
  "plugins:changed": undefined;
}

type Handler<T> = (payload: T) => void;

export interface PluginHostApi<C> {
  on<K extends keyof HostEvents>(event: K, fn: Handler<HostEvents[K]>): () => void;
  emit<K extends keyof HostEvents>(event: K, payload: HostEvents[K]): void;
  contribute(pluginId: string, c: Contributions<C>): void;
}

export const HOST_API_VERSION = "0.1.0";

type Version = [number, number, number];

function parseVersion(s: string): Version | undefined {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(s);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : undefined;
}

const compare = ([a, b, c]: Version, [x, y, z]: Version) => a - x || b - y || c - z;

/**
 * Whether `version` is in a semver range: `*`, `x.y.z`, `^x.y.z`, `~x.y.z` or `>=x.y.z`, with npm's 0.x rules
 * for `^` (^0.1.0 stops before 0.2.0, ^0.0.3 is 0.0.3 only). Any other range matches nothing.
 */
export function satisfies(version: string, range: string): boolean {
  const v = parseVersion(version);
  const [, op = "", at = ""] = /^(\^|~|>=)?\s*(.*)$/.exec(range.trim()) ?? [];
  if (!v) return false;
  if (!op && at === "*") return true;
  const from = parseVersion(at);
  if (!from || compare(v, from) < 0) return false;
  const [x, y, z] = from;
  const end: Version | undefined = op === ">=" ? undefined : op === "~" ? [x, y + 1, 0] : !op ? [x, y, z + 1] : x ? [x + 1, 0, 0] : y ? [0, y + 1, 0] : [0, 0, z + 1];
  return !end || compare(v, end) < 0;
}

/** Why a registered plugin stays off: its `engine` range rejects HOST_API_VERSION, or requirement `id` isn't registered, is blocked itself, or requires this plugin back. */
export type PluginBlock = { reason: "engine" } | { reason: "missing" | "requires" | "cycle"; id: string };

export class PluginHost<C = unknown> implements PluginHostApi<C> {
  private plugins = new Map<string, Plugin<C>>();
  private enabled = new Set<string>();
  /** Asked to be enabled while blocked: tried again whenever another plugin registers. */
  private waiting = new Set<string>();
  private late = new Map<string, Contributions<C>[]>();
  private teardown = new Map<string, () => void>();
  private handlers = new Map<keyof HostEvents, Set<Handler<never>>>();
  private version = 0;

  register(plugin: Plugin<C>, enabled = true) {
    this.plugins.set(plugin.manifest.id, plugin);
    if (enabled) this.enable(plugin.manifest.id);
    for (const id of this.waiting) this.enable(id);
  }

  list(): { plugin: Plugin<C>; enabled: boolean; blocked?: PluginBlock }[] {
    return [...this.plugins.values()].map((plugin) => {
      const enabled = this.enabled.has(plugin.manifest.id);
      return { plugin, enabled, blocked: enabled ? undefined : this.blocked(plugin.manifest) };
    });
  }

  isEnabled(id: string) {
    return this.enabled.has(id);
  }

  private blocked({ id, engine, requires = [] }: PluginManifest): PluginBlock | undefined {
    if (!satisfies(HOST_API_VERSION, engine)) return { reason: "engine" };
    for (const dep of requires) {
      const req = this.plugins.get(dep);
      if (!req) return { reason: "missing", id: dep };
      if (this.reaches(dep, id)) return { reason: "cycle", id: dep };
      if (this.blocked(req.manifest)) return { reason: "requires", id: dep };
    }
  }

  /** Whether `to` is `from` or one of its requirements, directly or through others. */
  private reaches(from: string, to: string, seen = new Set<string>()): boolean {
    if (from === to) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return (this.plugins.get(from)?.manifest.requires ?? []).some((dep) => this.reaches(dep, to, seen));
  }

  /** Enables a plugin after its requirements. A blocked one stays off until a later registration unblocks it. */
  enable(id: string) {
    const p = this.plugins.get(id);
    if (!p || this.enabled.has(id)) return;
    if (this.blocked(p.manifest)) {
      this.waiting.add(id);
      return;
    }
    this.waiting.delete(id);
    for (const dep of p.manifest.requires ?? []) this.enable(dep);
    this.enabled.add(id);
    const off = p.setup?.(this);
    if (off) this.teardown.set(id, off);
    this.changed();
  }

  /** Disables a plugin, and before it everything that requires it. */
  disable(id: string) {
    this.waiting.delete(id);
    if (!this.enabled.delete(id)) return;
    for (const p of this.plugins.values()) if (p.manifest.requires?.includes(id)) this.disable(p.manifest.id);
    this.teardown.get(id)?.();
    this.teardown.delete(id);
    this.late.delete(id);
    this.changed();
  }

  contribute(pluginId: string, c: Contributions<C>) {
    const list = this.late.get(pluginId) ?? [];
    list.push(c);
    this.late.set(pluginId, list);
    this.changed();
  }

  /** Monotonic counter, bumps whenever the set of contributions changes. */
  get revision() {
    return this.version;
  }

  private all(): Contributions<C>[] {
    const out: Contributions<C>[] = [];
    for (const id of this.enabled) {
      const p = this.plugins.get(id);
      if (p?.contributes) out.push(p.contributes);
      out.push(...(this.late.get(id) ?? []));
    }
    return out;
  }

  get<K extends keyof Contributions<C>>(key: K): NonNullable<Contributions<C>[K]> extends (infer T)[] ? T[] : never {
    return this.all().flatMap((c) => (c[key] as unknown[] | undefined) ?? []) as never;
  }

  slots(slot: string): SlotContribution<C>[] {
    return this.get("slots")
      .filter((s) => s.slot === slot)
      .sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
  }

  on<K extends keyof HostEvents>(event: K, fn: Handler<HostEvents[K]>): () => void {
    const set = this.handlers.get(event) ?? new Set();
    set.add(fn as Handler<never>);
    this.handlers.set(event, set);
    return () => set.delete(fn as Handler<never>);
  }

  emit<K extends keyof HostEvents>(event: K, payload: HostEvents[K]) {
    for (const fn of this.handlers.get(event) ?? []) {
      try {
        (fn as Handler<HostEvents[K]>)(payload);
      } catch (e) {
        // a broken plugin must never break the host
        console.error(`[plugin] handler for ${String(event)} failed`, e);
      }
    }
  }

  private changed() {
    this.version++;
    this.emit("plugins:changed", undefined);
  }
}
