import type { z } from "zod";
import type { Character, Entity, Grant, PlayEvent, RulePack } from "./types";
import type { CharacterSchema, EntitySchema, GRANT_TYPES, PlayEventSchema, RulePackSchema } from "./zod";

/**
 * Compile-time only: what the zod schemas accept must also type as the hand-written
 * types, so the two can't drift apart unnoticed (`tsc` fails here when they do).
 * Grants are checked by `GrantSchema`'s own type annotation, as long as it stays free of casts.
 */
type Assert<T extends true> = T;
type Fits<Out, T> = [Out] extends [T] ? true : false;
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

export type SchemasMatchTypes = [
  Assert<Fits<z.output<typeof EntitySchema>, Entity>>,
  Assert<Fits<z.output<typeof RulePackSchema>, RulePack>>,
  Assert<Fits<z.output<typeof PlayEventSchema>, PlayEvent>>,
  Assert<Fits<z.output<typeof CharacterSchema>, Character>>,
  // every type has a schema: an event type missing here would be dropped on import
  Assert<Same<z.output<typeof EntitySchema>["type"], Entity["type"]>>,
  Assert<Same<z.output<typeof PlayEventSchema>["type"], PlayEvent["type"]>>,
  Assert<Same<(typeof GRANT_TYPES)[number], Grant["type"]>>,
];
