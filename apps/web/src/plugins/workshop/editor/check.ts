const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Keys parsing dropped (the schemas ignore fields they don't know, e.g. a misspelt one), as paths. */
export function ignoredKeys(input: unknown, output: unknown, path = ""): string[] {
  if (Array.isArray(input)) return Array.isArray(output) ? input.flatMap((v, i) => ignoredKeys(v, output[i], `${path}[${i}]`)) : [];
  if (!isRecord(input) || !isRecord(output)) return [];
  return Object.keys(input).flatMap((k) => {
    const at = path ? `${path}.${k}` : k;
    return k in output ? ignoredKeys(input[k], output[k], at) : [at];
  });
}
