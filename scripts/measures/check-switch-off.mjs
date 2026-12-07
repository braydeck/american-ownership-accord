// Switch-off check for the macro core (src/lib/macro/). With params.macroCoreOn false (the
// default), runFiscalSimulation(BASE_PARAMS, 75) must reproduce the engine as it stood before the
// core was added (commit 3a61d91). `--write` stores the snapshot; without it the script compares
// every row of debtToGdp, totalRev and clDebtToGdp (plus all other numeric row fields) to it.
// Deterministic: the engine has no randomness.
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
  console.log(`${key}; ${checked} values checked, ${diffs} differ; milestones ${ms ? 'identical' : 'DIFFER'}`);
  if (diffs || !ms) process.exitCode = 1;
}
await server.close();
