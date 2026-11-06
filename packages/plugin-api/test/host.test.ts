import { describe, expect, it, vi } from "vitest";
import { PluginHost, satisfies, type Plugin, type PluginManifest } from "../src";

const p = (id: string, extra: Partial<Plugin<string>> = {}): Plugin<string> => ({
  manifest: { id, version: "1.0.0", name: id, engine: "^0.1.0", kind: "ui" },
  ...extra,
});
/** `p` with manifest fields of its own, e.g. `engine` or `requires`. */
const pm = (id: string, manifest: Partial<PluginManifest>, extra: Partial<Plugin<string>> = {}) => p(id, { ...extra, manifest: { ...p(id).manifest, ...manifest } });
const why = (host: PluginHost<string>, id: string) => host.list().find((x) => x.plugin.manifest.id === id)?.blocked;

describe("satisfies", () => {
  it("matches *, exact, ^ (npm's 0.x rules), ~ and >= ranges", () => {
    const inside: [string, string][] = [["0.1.0", "*"], ["0.1.0", "0.1.0"], ["0.1.0", "^0.1.0"], ["0.1.9", "^0.1.0"], ["0.0.3", "^0.0.3"], ["1.9.0", "^1.2.3"], ["1.2.9", "~1.2.3"], ["0.1.5", "~0.1.0"], ["2.0.0", ">=0.1.0"], ["0.1.0", ">= 0.1.0"], ["0.1.0", " ^0.1.0 "]];
    const outside: [string, string][] = [["0.1.1", "0.1.0"], ["0.2.0", "^0.1.0"], ["0.0.9", "^0.1.0"], ["0.0.4", "^0.0.3"], ["2.0.0", "^1.2.3"], ["1.2.2", "^1.2.3"], ["1.3.0", "~1.2.3"], ["0.0.9", ">=0.1.0"]];
    for (const [v, r] of inside) expect(satisfies(v, r), `${v} in ${r}`).toBe(true);
    for (const [v, r] of outside) expect(satisfies(v, r), `${v} in ${r}`).toBe(false);
  });
  it("matches nothing with a range it can't read", () => {
    for (const r of ["", "latest", "^0.1", "0.x", ">0.0.1", "<1.0.0", ">=0.1.0 <0.2.0", "^0.1.0 || ^1.0.0", "^0.1.0-beta"]) expect(satisfies("0.1.0", r), r).toBe(false);
  });
});

describe("PluginHost", () => {
  it("collects contributions from enabled plugins only, ordered", () => {
    const host = new PluginHost<string>();
    host.register(p("a", { contributes: { slots: [{ id: "x", slot: "s", order: 2, component: "X" }] } }));
    host.register(p("b", { contributes: { slots: [{ id: "y", slot: "s", order: 1, component: "Y" }] } }));
    host.register(p("c", { contributes: { slots: [{ id: "z", slot: "s", component: "Z" }] } }), false);
    expect(host.slots("s").map((s) => s.component)).toEqual(["Y", "X"]);
    host.enable("c");
    expect(host.slots("s")).toHaveLength(3);
    host.disable("a");
    expect(host.slots("s").map((s) => s.id)).toEqual(["y", "z"]);
  });
  it("enables dependencies and tears down setup on disable", () => {
    const host = new PluginHost<string>();
    const off = vi.fn();
    host.register(p("base", { setup: () => off }), false);
    host.register(p("ext", { manifest: { id: "ext", version: "1", name: "ext", engine: "*", kind: "ui", requires: ["base"] } }));
    expect(host.isEnabled("base")).toBe(true);
    host.disable("base");
    expect(off).toHaveBeenCalledOnce();
  });
  it("disables what requires a plugin before tearing that plugin down", () => {
    const host = new PluginHost<string>();
    const down: string[] = [];
    host.register(p("base", { setup: () => () => down.push("base") }));
    host.register(pm("ext", { requires: ["base"] }, { setup: () => () => down.push("ext") }));
    host.disable("base");
    expect(down).toEqual(["ext", "base"]);
    expect(host.isEnabled("ext")).toBe(false);
  });
  it("keeps plugins that require each other off", () => {
    const host = new PluginHost<string>();
    const needs = (id: string, dep: string) => p(id, { manifest: { id, version: "1", name: id, engine: "*", kind: "ui", requires: [dep] } });
    host.register(needs("a", "b"), false);
    host.register(needs("b", "a"), false);
    host.register(needs("c", "a"));
    host.enable("a");
    expect(host.isEnabled("a")).toBe(false);
    expect(host.isEnabled("b")).toBe(false);
    expect(host.list().map((x) => x.blocked)).toEqual([{ reason: "cycle", id: "b" }, { reason: "cycle", id: "a" }, { reason: "requires", id: "a" }]);
  });
  it("keeps a plugin whose engine range rejects the host API off, and says why", () => {
    const host = new PluginHost<string>();
    host.register(pm("next", { engine: "^0.2.0" }, { contributes: { slots: [{ id: "x", slot: "s", component: "X" }] } }));
    host.register(pm("odd", { engine: "latest" }), false);
    host.enable("odd");
    expect(host.slots("s")).toEqual([]);
    expect(host.list().map(({ enabled, blocked }) => ({ enabled, blocked }))).toEqual([
      { enabled: false, blocked: { reason: "engine" } },
      { enabled: false, blocked: { reason: "engine" } },
    ]);
  });
  it("keeps a plugin off while a requirement is missing or blocked", () => {
    const host = new PluginHost<string>();
    host.register(pm("ext", { requires: ["base"] }));
    host.register(pm("uses-ext", { requires: ["ext"] }));
    host.register(pm("old", { engine: "^0.0.1" }));
    host.register(pm("uses-old", { requires: ["old"] }));
    expect(host.list().filter((x) => x.enabled)).toEqual([]);
    expect(why(host, "ext")).toEqual({ reason: "missing", id: "base" });
    expect(why(host, "uses-ext")).toEqual({ reason: "requires", id: "ext" });
    expect(why(host, "uses-old")).toEqual({ reason: "requires", id: "old" });
  });
  it("enables a plugin registered before its requirement once that registers, unless it was disabled meanwhile", () => {
    const host = new PluginHost<string>();
    host.register(pm("ext", { requires: ["base"] }));
    host.register(pm("later", { requires: ["base"] }));
    host.disable("later");
    host.register(p("base"), false);
    expect(host.isEnabled("base")).toBe(true);
    expect(host.isEnabled("ext")).toBe(true);
    expect(host.isEnabled("later")).toBe(false);
    expect(why(host, "later")).toBeUndefined();
  });
  it("isolates failing event handlers", () => {
    const host = new PluginHost<string>();
    const ok = vi.fn();
    vi.spyOn(console, "error").mockImplementation(() => {});
    host.on("plugins:changed", () => {
      throw new Error("boom");
    });
    host.on("plugins:changed", ok);
    host.emit("plugins:changed", undefined);
    expect(ok).toHaveBeenCalled();
  });
});
