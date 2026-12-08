// Switch-off check for the macro core (src/lib/macro/). With params.macroCoreOn false (the
// default), runFiscalSimulation(BASE_PARAMS, 75) must reproduce the engine as it stood before the
// core was added (commit 3a61d91). `--write` stores the snapshot; without it the script compares
// every row of debtToGdp, totalRev and clDebtToGdp (plus all other numeric row fields) to it.
// Also checks that no row field is added with the core off and that the public-sector perimeter hook
// (src/lib/macro/public-sector.js) stays inert there. Deterministic: the engine has no randomness.
// Run: node scripts/measures/check-switch-off.mjs [--write]
import { createServer } from 'vite';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const SNAP = 'scripts/output/measures/engine-snapshot-3a61d91.json';
const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const { rows, milestones } = F.runFiscalSimulation(F.BASE_PARAMS, 75);
const strip = r => Object.fromEntries(Object.entries(r).filter(([, v]) => typeof v === 'number' || typeof v === 'boolean'));
const now = { milestones, rows: rows.map(strip) };
if (process.argv.includes('--write') || !existsSync(SNAP)) {
  writeFileSync(SNAP, JSON.stringify(now));
  console.log(`wrote ${SNAP}: ${rows.length} rows`);
} else {
  const ref = JSON.parse(readFileSync(SNAP, 'utf8'));
  let diffs = 0, checked = 0;
  ref.rows.forEach((r, i) => {
    for (const [k, v] of Object.entries(r)) {
      checked++;
      if (now.rows[i]?.[k] !== v) { if (diffs++ < 20) console.log(`year ${r.year} ${k}: ${v} -> ${now.rows[i]?.[k]}`); }
    }
  });
  const ms = JSON.stringify(ref.milestones) === JSON.stringify(now.milestones);
  const key = ['debtToGdp', 'totalRev', 'clDebtToGdp'].map(k => ref.rows.every((r, i) => r[k] === now.rows[i][k]) ? `${k} identical` : `${k} DIFFERS`).join(', ');
  // No row field added with the core off beyond the known ones (new modules may only hook in when
  // it is on). Reporting fields added since the snapshot: clEffectiveRate (current law's Treasury
  // rate, 4a9c825) and fundDiversified (the AMCF diversified pool, 07990a1).
  const KNOWN_ADDED = new Set(['clEffectiveRate', 'fundDiversified']);
  const addedKeys = [...new Set(now.rows.flatMap((r, i) => Object.keys(r).filter(k => !(k in ref.rows[i]) && !KNOWN_ADDED.has(k))))];
  const added = addedKeys.length;
  if (added) console.log(`added fields: ${addedKeys.join(', ')}`);
  // Public-sector perimeter (src/lib/macro/public-sector.js): its engine hook records only with the
  // core on, so a core-off run carries no macro state and the perimeter refuses it.
  const PS = await server.ssrLoadModule('/src/lib/macro/public-sector.js');
  const res = F.runFiscalSimulation(F.BASE_PARAMS, 75);
  let refused = false;
  try { PS.publicPerimeter(res, F.BASE_PARAMS); } catch { refused = true; }
  const perimeterInert = res.macroState === undefined && refused;
  console.log(`${key}; ${checked} values checked, ${diffs} differ, ${added} fields added; milestones ${ms ? 'identical' : 'DIFFER'}; perimeter hook ${perimeterInert ? 'inert' : 'ACTIVE'} with the core off`);
  if (diffs || added || !ms || !perimeterInert) process.exitCode = 1;
}
await server.close();
