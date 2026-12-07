// Core-on check for the macro core (src/lib/macro/). With params.macroCoreOn true and no shock draw
// (macroShockDraw null), runFiscalSimulation(BASE_PARAMS, 75) must reproduce the deterministic core
// as it stood at commit 78c17ad (pieces 1-3, before the shocks of piece 4). `--write` stores the
// snapshot; without it the script compares every numeric row field, including the nested macro
// block, to it. Deterministic: no randomness.
// Run: node scripts/measures/check-core-on.mjs [--write]
import { createServer } from 'vite';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const SNAP = 'scripts/output/measures/core-on-snapshot-78c17ad.json';
const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const { rows, milestones } = F.runFiscalSimulation({ ...F.BASE_PARAMS, macroCoreOn: true }, 75);
const flat = (o, pre = '', out = {}) => {
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'number' || typeof v === 'boolean') out[pre + k] = v;
    else if (v && typeof v === 'object') flat(v, `${pre}${k}.`, out);
  }
  return out;
};
const now = { milestones, rows: rows.map(r => flat(r)) };
if (process.argv.includes('--write') || !existsSync(SNAP)) {
  writeFileSync(SNAP, JSON.stringify(now));
  console.log(`wrote ${SNAP}: ${rows.length} rows`);
} else {
  const ref = JSON.parse(readFileSync(SNAP, 'utf8'));
  let diffs = 0, checked = 0;
  ref.rows.forEach((r, i) => {
    const keys = new Set([...Object.keys(r), ...Object.keys(now.rows[i] ?? {})]);
    for (const k of keys) {
      checked++;
      if (now.rows[i]?.[k] !== r[k]) { if (diffs++ < 20) console.log(`year ${i + 1} ${k}: ${r[k]} -> ${now.rows[i]?.[k]}`); }
    }
  });
  const ms = JSON.stringify(ref.milestones) === JSON.stringify(now.milestones);
  console.log(`core on: ${checked} values checked, ${diffs} differ; milestones ${ms ? 'identical' : 'DIFFER'}`);
  if (diffs || !ms) process.exitCode = 1;
}
await server.close();
