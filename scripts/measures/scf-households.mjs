// SCF 2025 households benchmarked to the Fed's Distributional Financial Accounts (2025:Q3), shared by
// scripts/measures/household-report.mjs and scripts/measures/homeowner-credit-cells.mjs.
// Provenance: scripts/measures/data/scf2025-households.csv (Federal Reserve SCF 2025 public extract)
// and data/household-sources.json (DFA 2025:Q3 net worth and household counts by wealth group), both
// from scripts/measures/household-sources.py. Deterministic; no randomness.
//
// Households are ranked by net worth and benchmarked to the DFA wealth groups (bottom 50%, next 40%,
// next 9%, next 0.9%, top 0.1%): weights scaled to each group's DFA household count and values to its
// DFA net worth. The Forbes billionaires the SCF leaves out enter as the BILL and ELON personas inside
// the DFA top 0.1%. Each household then takes the persona of its SCF income rank (deciles, P90-99,
// top 1%).
import { readFileSync } from 'node:fs';

export const HOUSEHOLDS = 133e6;
const DFA_GROUPS = [['Bottom50', 0.5], ['Next40', 0.9], ['Next9', 0.99], ['RemainingTop1', 0.999], ['TopPt1', 1]];
const WEALTH_FIELDS = ['nw', 'eq', 'bus', 'houses', 'fin', 'retq', 'oresre', 'nnresre', 'mrthel', 'debt'];

export function loadScfHouseholds(D, S) {
  // row: position in the CSV (the summary extract's order), kept through the sorts below.
  const scf = readFileSync('scripts/measures/data/scf2025-households.csv', 'utf8').trim().split('\n').slice(1).map((l, row) => {
    const [imp, wgt, income, nw, eq, bus, houses, adults, kids, wageinc, businc, intdiv, kginc, ssret, transf, age, fin, retq, oresre, nnresre, mrthel, debt] = l.split(',').map(Number);
    return { row, imp, wgt, income, nw, eq, bus, houses, adults, kids, wageinc, businc, intdiv, kginc, ssret, transf, age, fin, retq, oresre, nnresre, mrthel, debt };
  });
  const dfa = S.dfa2025q3.byWealth;
  const synth = ['BILL', 'ELON'].map(k => ({ k, households: D.POP[k] * HOUSEHOLDS, nw: D.DEMOS[k].nw }));
  const totW = scf.reduce((s, h) => s + h.wgt, 0);
  scf.sort((a, b) => a.nw - b.nw);
  let cum = 0;
  for (const h of scf) { cum += h.wgt; h.dfa = DFA_GROUPS.find(([, top]) => cum / totW <= top + 1e-12)?.[0] ?? 'TopPt1'; }
  for (const [g] of DFA_GROUPS) {
    const hs = scf.filter(h => h.dfa === g), w = hs.reduce((s, h) => s + h.wgt, 0), v = hs.reduce((s, h) => s + h.wgt * h.nw, 0);
    const sy = g === 'TopPt1' ? synth : [];
    const count = dfa[g].households - sy.reduce((s, x) => s + x.households, 0), value = dfa[g]['Net worth'] - sy.reduce((s, x) => s + x.households * x.nw, 0);
    const wScale = count / w, vScale = value / (v * wScale);
    for (const h of hs) { h.wgt *= wScale; for (const f of WEALTH_FIELDS) h[f] *= vScale; }
  }
  // Persona by SCF income rank.
  scf.sort((a, b) => a.income - b.income);
  const W2 = scf.reduce((s, h) => s + h.wgt, 0) + synth.reduce((s, x) => s + x.households, 0);
  cum = 0;
  for (const h of scf) { cum += h.wgt; const s = cum / W2; h.k = s < 0.9 ? D.DEMO_KEYS[Math.min(8, Math.floor(s * 10))] : s < 0.99 ? 'T10' : 'T1'; }
  return { scf, synth };
}
