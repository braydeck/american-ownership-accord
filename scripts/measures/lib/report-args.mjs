// Shared --params / --out options for the measure reports, to run a design other than the core-on
// default without changing the default. --params takes JSON or @path to a JSON file, merged over
// CORE_BASE_PARAMS; a null upper bound in incomeTaxBrackets is the open top bracket (JSON has no
// Infinity). --out DIR writes the report there instead of scripts/output/measures.
import { readFileSync } from 'node:fs';

export function reportArgs(argv = process.argv) {
  const argOf = name => { const i = argv.indexOf(name); return i > 0 ? argv[i + 1] : null; };
  const raw = argOf('--params');
  const overrides = JSON.parse(raw == null ? '{}' : raw.startsWith('@') ? readFileSync(raw.slice(1), 'utf8') : raw);
  if (Array.isArray(overrides.incomeTaxBrackets)) overrides.incomeTaxBrackets = overrides.incomeTaxBrackets.map(([b, r]) => [b == null ? Infinity : b, r]);
  return { overrides, outDir: argOf('--out') ?? 'scripts/output/measures', custom: raw != null };
}
