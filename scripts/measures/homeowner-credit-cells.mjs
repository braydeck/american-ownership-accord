// Owners at enactment for the homeowner credit (src/lib/macro/homeowner-credit.js): SCF 2025 owner
// households (HOUSES > 0), benchmarked to the DFA 2025:Q3 (scf-households.mjs), collapsed into cells
// by Year-0 head age band (5 years), couple (two adults), home value bin (log steps of 0.15) and the
// persona of the household's income rank (homeowner-credit.js creditCellKey).
// Each cell: [key, mean head age, couple 0/1, households, mean share of SCF owner-occupied home
// value (th), k], k = the household layer's Year-1 home land loss net of the existing land-tax
// credit's gain over the gross loss, for the cell's persona: 1 - (gain_k / mean home value of the
// persona's households) / (owner-occupied land loss per Year-0 household / SCF home value), the
// split household-report.mjs nwParts uses (homeLand = -loss x houses / total + gain x houses / mean).
// Provenance: scripts/measures/data/scf2025-households.csv and data/household-sources.json
// (scripts/measures/household-sources.py); the engine's Year-1 land loss and household-model.js
// landCreditGain from the core-on deterministic run with BASE_PARAMS (the credit itself does not
// change Year-1 values). BILL and ELON (799 households, no SCF age) are left out [U].
// Also writes the targeting data for the sizing variants (Year-0 wealth lines and sub-cells; see below).
// Writes src/lib/macro/homeowner-credit-cells.json. Deterministic; no randomness.
// Run: node scripts/measures/homeowner-credit-cells.mjs
import { createServer } from 'vite';
import { readFileSync, writeFileSync } from 'node:fs';
import { loadScfHouseholds } from './scf-households.mjs';

const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const H = await server.ssrLoadModule('/src/lib/household-model.js');
const D = await server.ssrLoadModule('/src/lib/demographics.js');
const HC = await server.ssrLoadModule('/src/lib/macro/homeowner-credit.js');
const S = JSON.parse(readFileSync('scripts/measures/data/household-sources.json', 'utf8'));

const P = { ...F.BASE_PARAMS, macroCoreOn: true, homeownerCreditOn: false };
const fx = { ...P, grants: F.realGrantSeries(P), hh: F.householdFiscalSeries(P, 35) };
const { scf, synth } = loadScfHouseholds(D, S);
const sumW = f => scf.reduce((t, x) => t + x.wgt * f(x), 0);
const HOUSES_TOTAL = sumW(x => x.houses);
const meanHouses = Object.fromEntries(D.DEMO_KEYS.map(k => { const xs = scf.filter(x => x.k === k); const w = xs.reduce((t, x) => t + x.wgt, 0); return [k, w > 0 ? xs.reduce((t, x) => t + x.wgt * x.houses, 0) / w : 0]; }));
const lossPerHousehold = fx.hh[1].ownerLandLoss / HOUSES_TOTAL;
const kOf = k => 1 - (meanHouses[k] > 0 ? H.landCreditGain(k, 1, fx) / meanHouses[k] : 0) / lossPerHousehold;
const cells = new Map();
for (const x of scf.filter(x => x.houses > 0)) {
  const key = HC.creditCellKey(x.age, x.adults, x.houses, x.k);
  const c = cells.get(key) ?? { w: 0, wa: 0, wt: 0, couple: x.adults >= 2 ? 1 : 0, k: kOf(x.k) };
  c.w += x.wgt; c.wa += x.wgt * x.age; c.wt += x.wgt * x.houses / HOUSES_TOTAL;
  cells.set(key, c);
}
const rows = [...cells.entries()].sort(([a], [b]) => a < b ? -1 : 1)
  .map(([key, c]) => [key, +(c.wa / c.w).toFixed(3), c.couple, +c.w.toFixed(3), +(c.wt / c.w).toPrecision(8), +c.k.toFixed(6)]);
// Targeted variants (homeowner-credit.js creditInit, sizing only): Year-0 wealth lines from every
// household ranked by benchmarked SCF net worth with BILL and ELON (weighted percentiles), and for
// each target the cells whose households differ in eligibility, split into sub-cells by
// creditSubKey: [share of the cell's households, mean multiplier, mean Year-0 net worth or null, key].
const ranked = [...scf.map(x => ({ w: x.wgt, nw: x.nw })), ...synth.map(s => ({ w: s.households, nw: s.nw }))].sort((a, b) => a.nw - b.nw);
const totalW = ranked.reduce((t, x) => t + x.w, 0);
const lineAt = q => { let c = 0; for (const x of ranked) { c += x.w; if (c / totalW >= q) return x.nw; } return ranked[ranked.length - 1].nw; };
const wealthLines = Object.fromEntries([['p50', 0.5], ['p80', 0.8], ['p90', 0.9], ['p99', 0.99]].map(([k, q]) => [k, Math.round(lineAt(q))]));
const index = new Map(rows.map((r, i) => [r[0], i]));
const split = {};
for (const target of HC.CREDIT_TARGETS.filter(t => t !== 'all')) {
  const byCell = new Map();
  for (const x of scf.filter(x => x.houses > 0)) {
    const ci = index.get(HC.creditCellKey(x.age, x.adults, x.houses, x.k)), sub = HC.creditSubKey(target, x.nw, wealthLines);
    const mult = target === 'bottom80' ? (x.nw < wealthLines.p80 ? 1 : 0) : target === 'phaseP80P90' ? HC.phaseFactor(x.nw, wealthLines) : 1;
    const m = byCell.get(ci) ?? new Map(), e = m.get(sub) ?? { w: 0, wm: 0, wnw: 0 };
    e.w += x.wgt; e.wm += x.wgt * mult; e.wnw += x.wgt * x.nw; m.set(sub, e); byCell.set(ci, m);
  }
  split[target] = {};
  for (const [ci, m] of [...byCell.entries()].sort((a, b) => a[0] - b[0])) {
    const subs = [...m.entries()].sort(([a], [b]) => a < b ? -1 : 1), W = subs.reduce((t, [, e]) => t + e.w, 0);
    if (subs.length === 1 && subs[0][0] === 'e') continue;
    split[target][ci] = subs.map(([sub, e]) => [+(e.w / W).toPrecision(8), +(e.wm / e.w).toPrecision(8),
      target === 'nwCap' && sub !== 'e' ? (sub === 'z' ? 0 : +(e.wnw / e.w).toPrecision(8)) : null, sub]);
  }
}
const out = {
  generated: 'scripts/measures/homeowner-credit-cells.mjs',
  fields: ['key (age band | couple | home value bin | persona)', 'mean Year-0 head age', 'couple', 'households', 'mean share of SCF owner-occupied home value', 'net-of-existing-credit loss ratio'],
  ownerHouseholdsM: +(rows.reduce((t, r) => t + r[3], 0) / 1e6).toFixed(3),
  sharesSum: +rows.reduce((t, r) => t + r[3] * r[4], 0).toFixed(6),
  cells: rows,
  targeting: { wealthLines,
    note: 'Year-0 net worth lines (SCF 2025 benchmarked to DFA 2025:Q3, with BILL and ELON); split[target][cell index] = [[share of households, multiplier, mean Year-0 net worth (nwCap) or null, sub-cell key], ...] for cells whose households differ under the target',
    split },
};
writeFileSync('src/lib/macro/homeowner-credit-cells.json', JSON.stringify(out) + '\n');
console.log(`targeting: lines ${JSON.stringify(out.targeting.wealthLines)}; split cells ${Object.entries(split).map(([t, c]) => `${t} ${Object.keys(c).length} (${Object.values(c).reduce((n, v) => n + v.length, 0)} sub-cells)`).join(', ')}`);
console.log(`wrote ${rows.length} cells, ${out.ownerHouseholdsM}M owner households, home value shares sum ${out.sharesSum}; k range ${Math.min(...rows.map(r => r[5]))}-${Math.max(...rows.map(r => r[5]))}`);
await server.close();
