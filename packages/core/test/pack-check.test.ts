import { describe, expect, it } from "vitest";
import { checkPack, type Entity, type RulePack } from "../src";
import { fixturePack } from "./fixture";

const house = (over: Partial<RulePack>): RulePack => ({ id: "house", version: "1", system: "dnd5e-2024", name: "House", entities: [], ...over });

describe("checkPack", () => {
  it("warns about tool keys that name no item and mastery keys that name no weapon", () => {
    const lute: Entity = { id: "item:lute", type: "item", itemType: "tool", name: "Lute" };
    const feat: Entity = {
      id: "feat:house-training",
      type: "feat",
      name: "Training",
      category: "general",
      grants: [
        { type: "proficiency", kind: "tool", key: "item:lute" },
        { type: "proficiency", kind: "tool", key: "lute" },
        { type: "proficiency", kind: "mastery", key: "item:longsword" },
        { type: "proficiency", kind: "mastery", key: "item:shield" },
        { type: "choice", id: "tools", name: "Tools", count: 1, from: { kind: "proficiency", profKind: "tool", keys: ["item:lute", "item:nope"] } },
        { type: "choice", id: "masteries", name: "Masteries", count: 1, from: { kind: "proficiency", profKind: "mastery", keys: "any" } },
      ],
    };
    const r = checkPack(house({ entities: [lute, feat] }), [fixturePack]);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([
      'feat:house-training: tool proficiency "lute" matches no item',
      'feat:house-training: weapon mastery "item:shield" matches no weapon',
      'feat:house-training choice tools: tool proficiency "item:nope" matches no item',
    ]);
  });

  it("checks patched entities against the entity schema", () => {
    const r = checkPack(house({ patches: [{ target: "class:fighter", set: { hitDie: "10" } }] }), [fixturePack]);
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toMatch(/^patch class:fighter: the patched entity is invalid \(hitDie: /m);
  });

  it("warns about patch removals that match nothing", () => {
    const remove = [{ type: "feature" as const, id: "action-surge" }, { type: "feature" as const, id: "action-surges" }];
    const r = checkPack(house({ patches: [{ target: "class:fighter", levels: { "2": { remove } }, starting: { remove: [{ key: "nope" }] } }] }), [fixturePack]);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([
      'patch class:fighter starting remove {"key":"nope"} matched nothing',
      'patch class:fighter@2 remove {"type":"feature","id":"action-surges"} matched nothing',
    ]);
  });

  it("checks the pack's global grants", () => {
    const r = checkPack(house({ globalGrants: [{ type: "grant", entity: "feat:nope" }, { type: "modifier", target: "ac", value: "1 +" }] }), [fixturePack]);
    expect(r.errors[0]).toBe("globalGrants: feat:nope does not exist");
    expect(r.errors[1]).toMatch(/^globalGrants modifier ac: /);
  });

  it("warns about class ids without the class: prefix", () => {
    const fighter = fixturePack.entities.find((e) => e.id === "class:fighter")!;
    const r = checkPack(house({ entities: [{ ...fighter, id: "brew:fighter" }, { ...fighter, id: "fighter" }] }), [fixturePack]);
    expect(r.warnings).toContain('brew:fighter: class ids need the "class:" prefix; formulas (@class.<name>.level) and the builder find classes by it');
    expect(r.warnings).toContain('fighter: ids are usually "<type>:<name>" (e.g. "class:fighter")');
  });
});
