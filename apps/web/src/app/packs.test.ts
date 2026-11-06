import type { Engine, RulePack } from "@forge/core";
import { srd52 } from "@forge/pack-srd52";
import { describe, expect, it } from "vitest";
import type { StoredPack } from "./db";
import { host } from "./host";
import { BASE_PACKS, engineFor } from "./packs";

const pack = (id: string): RulePack => ({ id, version: "1", system: srd52.system, name: id, entities: [] });
const stored = (id: string): StoredPack => ({ id, origin: "homebrew", enabled: true, updatedAt: 1, pack: pack(id) });
const ids = (e: Engine) => e.reg.packs.map((p) => p.id);

describe("one engine for every useEngine() caller", () => {
  const user = [stored("house:a")];

  it("is the same instance while plugins, user packs and base packs stay the same", () => {
    expect(engineFor(host.revision, user)).toBe(engineFor(host.revision, user));
  });

  it("is rebuilt when the user packs change", () => {
    const before = engineFor(host.revision, user);
    const after = engineFor(host.revision, [...user, stored("house:b")]);
    expect(after).not.toBe(before);
    expect(ids(after)).toContain("house:b");
  });

  it("is rebuilt when a plugin contributes rules", () => {
    const before = engineFor(host.revision, user);
    host.register({ manifest: { id: "test.rules", version: "1.0.0", name: "rules", engine: "^0.1.0", kind: "data" }, contributes: { rulePacks: [pack("plugin:rules")] } });
    const after = engineFor(host.revision, user);
    expect(after).not.toBe(before);
    expect(ids(after)).toContain("plugin:rules");
  });

  it("is rebuilt when a base pack arrives late (the PHB chunk)", () => {
    const before = engineFor(host.revision, user);
    BASE_PACKS.push(pack("phb:late"));
    try {
      const after = engineFor(host.revision, user);
      expect(after).not.toBe(before);
      expect(ids(after)).toContain("phb:late");
    } finally {
      BASE_PACKS.pop();
    }
  });
});
