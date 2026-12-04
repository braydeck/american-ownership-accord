// Red team, Growth Tax item 4.11: company values when public and worker trusts hold 42% of every company, 2026-12-04.
// Engine files are not edited. Runs on the ruled 4.1 equity basis (scripts/lib/redteam-growth-tax-equity-basis.mjs,
// globalThis.__GT = { debtShare: 0.231, revalEquityOnly: true }). No randomness (seed 42 would apply if any were added).
//
// The engine holds company value at a fixed ratio to GDP (startingEvRatio 2.4, fiscal-engine.js:42; value grows with
// nominal GDP, :699-713) whoever owns the shares. Each case below multiplies market value by a factor that phases in
// with last year's ownership (AMCF share a, worker-trust share w of all value, both from the engine's own rows):
//   SWF discount (Bortolotti, Fotak and Megginson 2015, RFS 28(11), Table 5 panel A): SWF discount -1.31% of value
//     (3-day CAR vs private investments matched on target and deal) at a mean stake of 8.45% (Table 2),
//     so 0.155% of value per point of stake: factor 1 - 0.155 * a. Upper bound for a nonvoting fund: the paper ties
//     the discount to board seats and political funds, and Norway's passive stakes show a positive stake effect.
//   Labor voice, linear (Faleye, Mehrotra and Morck 2006, JFQA; NBER w11254 Table 3 col. I): Tobin's q -0.0158 per
//     point of shares voted by employees, read by the authors as -16% at a 10% block. Applied to the covered firms'
//     worker vote share w/cov/(1-a): economy-wide factor 1 - 1.58 * w / (1 - a).
//   Labor voice, indicator (same paper, Table 3 col. II): -0.2296 (-23%) where employees vote 5% or more.
//     Factor 1 - 0.2296 * w / 0.21 (coverage times the five-year ramp).
//   Each labor case runs two ways: price only (payouts unchanged, so the fund's cash yield on value rises by 1/factor)
//   and price and payouts (the engine's own yield on value, so payouts fall with value).
//   Labor productivity (same paper, Table 6 col. VIII): real sales per employee 5.4% lower per 10 points of employee
//     voting power. Applied to output of covered firms: GDP factor 1 - 0.77 * 0.54 * w / (1 - a), with 0.77 the
//     business sector's share of nominal GDP in 2024 (BLS Productivity and Costs technical note).
//   Codetermination productivity (Jaeger, Schoefer and Heining 2021, QJE; NBER w26519 p. 3): value added per worker
//     "2 to 8%" higher with one-third worker board seats, no profit effect. Low end, covered output:
//     GDP factor 1 + 0.77 * 0.02 * w / 0.21.
//   Measurement steps (for scale, no source): a constant shading of measured value from Year 1 of 5% (all firms,
//     year-end price management) and one year of value growth on pass-through value (a one-year appraisal lag).
//     The Growth Tax is paid in shares at the measured price, so a constant shading cancels after the first year;
//     these runs size the first-year loss. Shading is applied to measured value only (base, high-water mark history,
//     cap and the price scrip converts at); fund units keep trading at market value. A third run also lowers the
//     units' value, as if the shading were priced.
// Output: scripts/output/redteam-growth-tax-ownership-value.json. Sizes are differences from the 4.1-basis run in the
// same growth case.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';
import { FE_EQUITY_BASIS } from './lib/redteam-growth-tax-equity-basis.mjs';

const OV = [
  ['const accordLevel = growthLevel * immLevel;',
   'const accordLevel = growthLevel * immLevel * (globalThis.__OV?.gdp ? globalThis.__OV.gdp(yr, globalThis.__OWN) : 1);'],
  ['const evInc = fundInc * valGap, evEnt = fundEnt * valGap, totalEV = evInc + evEnt;',
   'const __VM = globalThis.__OV?.mult ? globalThis.__OV.mult(yr, globalThis.__OWN) : 1;\n'
   + '    const evInc = fundInc * valGap * __VM, evEnt = fundEnt * valGap * __VM, totalEV = evInc + evEnt;\n'
   + '    const __MM = globalThis.__OV?.meas ? globalThis.__OV.meas(yr, globalThis.__OWN) : 1;'],
  // Measured value for the Growth Tax only (base, high-water mark history, cap and the price scrip converts at).
  ['const poolEv = poolShare.map(s => evInc * s);', 'const poolEv = poolShare.map(s => evInc * __MM * s);'],
  ['p.growthTaxRate * Math.max(0, evEnt - hwmEnt - kCredit * evEnt)', 'p.growthTaxRate * Math.max(0, evEnt * __MM - hwmEnt - kCredit * evEnt * __MM)'],
  ['histInc.push(evInc); histEnt.push(evEnt);', 'histInc.push(evInc * __MM); histEnt.push(evEnt * __MM);'],
  ['Math.max(0, AMCF_OWNERSHIP_CAP - fEnt) * evEnt * __LAM);', 'Math.max(0, AMCF_OWNERSHIP_CAP - fEnt) * evEnt * __MM * __LAM);'],
  ['fEnt += evEnt > 0 ? scripEnt / (evEnt * __LAM) : 0;', 'fEnt += evEnt > 0 ? scripEnt / (evEnt * __MM * __LAM) : 0;'],
  ['const combinedYield = payoutGdp / (p.startingEvRatio * (1 - __D) * (p.revaluationOn ? 1 + p.revaluationPct : 1));',
   'const combinedYield = payoutGdp / (p.startingEvRatio * (1 - __D) * (p.revaluationOn ? 1 + p.revaluationPct : 1)) / (globalThis.__OV?.priceOnly ? __VM : 1);'],
  ['const amcfOwnershipPct = totalEV > 0 ? fundDomestic / (totalEV * __LAM) : 0;',
   'const amcfOwnershipPct = totalEV > 0 ? fundDomestic / (totalEV * __LAM) : 0;\n'
   + '    globalThis.__OWN = { a: amcfOwnershipPct, w: totalEV > 0 ? workerEquity / (totalEV * __LAM) : 0, pass: passEv0 / ev0 };'],
];
const s = await createServer({
  root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'growth-tax-ownership-value', transform(code, id) {
    if (!id.split('?')[0].endsWith('/src/lib/fiscal-engine.js')) return;
    for (const [a, b] of [...FE_EQUITY_BASIS, ...OV]) {
      const n = code.split(a).length - 1;
      if (n !== 1) throw new Error(`anchor found ${n} times: ${a.slice(0, 70)}`);
      code = code.replace(a, b);
    }
    return code;
  } }],
});
const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
const P = F.BASE_PARAMS;
const GT = { debtShare: 0.231, revalEquityOnly: true };
const r1 = (x) => +x.toFixed(1), r2 = (x) => +x.toFixed(2);
const O0 = { a: 0, w: 0, pass: 0 };
const own = (o) => o ?? O0;

const CASES = {
  'SWF discount, AMCF stake': { mult: (y, o) => 1 - 0.155 * own(o).a, priceOnly: true },
  'Labor voice linear, price only': { mult: (y, o) => 1 - 1.58 * own(o).w / (1 - own(o).a), priceOnly: true },
  'Labor voice linear, price and payouts': { mult: (y, o) => 1 - 1.58 * own(o).w / (1 - own(o).a), priceOnly: false },
  'Labor voice indicator, price only': { mult: (y, o) => 1 - 0.2296 * own(o).w / 0.21, priceOnly: true },
  'Labor voice indicator, price and payouts': { mult: (y, o) => 1 - 0.2296 * own(o).w / 0.21, priceOnly: false },
  'SWF + labor indicator, price only': { mult: (y, o) => (1 - 0.155 * own(o).a) * (1 - 0.2296 * own(o).w / 0.21), priceOnly: true },
  // Priced at enactment (as in 4.7): the end-state discount lands in Year 1. Worker coverage 0.895 = the engine's
  // Year-35 worker share (18.8%) over 21%.
  'Labor voice indicator, priced at enactment': { mult: (y) => (y >= 1 ? 1 - 0.2296 * 0.895 : 1), priceOnly: true },
  'Labor productivity, GDP': { gdp: (y, o) => 1 - 0.77 * 0.54 * own(o).w / (1 - own(o).a) },
  'Codetermination productivity +2%, GDP': { gdp: (y, o) => 1 + 0.77 * 0.02 * own(o).w / 0.21 },
  'Year-end shading 5% from Year 1': { meas: (y) => (y >= 1 ? 0.95 : 1) },
  'Pass-through one-year appraisal lag': { meas: (y, o) => (y >= 1 ? 1 - 0.062 * own(o).pass : 1) },
  'Year-end shading 5%, priced into fund units too': { mult: (y) => (y >= 1 ? 0.95 : 1), priceOnly: true },
};

function run(ov, extra = {}) {
  globalThis.__GT = GT; globalThis.__OV = ov; globalThis.__OWN = undefined;
  const rows = F.runFiscalSimulation({ ...P, ...extra }, 35).rows;
  globalThis.__GT = globalThis.__OV = globalThis.__OWN = undefined;
  const at = (y) => rows[y - 1];
  const d = rows.slice(0, 35).map((x) => x.debtToGdp);
  const peak = Math.max(...d);
  return {
    debt: { y10: at(10).debtToGdp, y20: at(20).debtToGdp, y35: at(35).debtToGdp, peak, peakYear: d.indexOf(peak) + 1 },
    amcfPct: { y10: r1(at(10).amcfOwnershipPct), y20: r1(at(20).amcfOwnershipPct), y35: r1(at(35).amcfOwnershipPct) },
    workerPct: { y5: r1(at(5).workerOwnershipPct), y35: r1(at(35).workerOwnershipPct) },
    growthTaxPctGdp: { y5: r2(at(5).growthTax / at(5).nominalGdp * 100), y10: r2(at(10).growthTax / at(10).nominalGdp * 100) },
    evPctGdp: { y10: r1(at(10).totalEV / at(10).nominalGdp * 100), y35: r1(at(35).totalEV / at(35).nominalGdp * 100) },
  };
}

const out = { notes: 'Ruled 4.1 equity basis on the working tree at run time. d* fields are differences from the 4.1-basis run in the same growth case.', cases: {} };
for (const [gLabel, extra] of [['central', {}], ['low', { growthCase: 'low' }]]) {
  const base = run(null, extra);
  const res = { base };
  for (const [k, ov] of Object.entries(CASES)) {
    const x = run(ov, extra);
    res[k] = { ...x, dY35: r1(x.debt.y35 - base.debt.y35), dPeak: r1(x.debt.peak - base.debt.peak), dY20: r1(x.debt.y20 - base.debt.y20) };
  }
  out.cases[gLabel] = res;
  console.log(`\n== ${gLabel}: base GT Y5/Y10 ${base.growthTaxPctGdp.y5}/${base.growthTaxPctGdp.y10}, Y20 ${base.debt.y20}, Y35 ${base.debt.y35}, peak ${base.debt.peak} (Yr ${base.debt.peakYear}), AMCF Y20 ${base.amcfPct.y20}%, worker Y35 ${base.workerPct.y35}%, EV/GDP Y35 ${base.evPctGdp.y35}`);
  for (const [k, x] of Object.entries(res)) if (k !== 'base')
    console.log(`${k.padEnd(42)} dY35 ${String(x.dY35).padStart(6)}  dPeak ${String(x.dPeak).padStart(6)}  dY20 ${String(x.dY20).padStart(6)}  AMCF Y20 ${x.amcfPct.y20}%  GT Y5/Y10 ${x.growthTaxPctGdp.y5}/${x.growthTaxPctGdp.y10}  EV/GDP Y10 ${x.evPctGdp.y10}`);
}
writeFileSync('scripts/output/redteam-growth-tax-ownership-value.json', JSON.stringify(out, null, 2));
await s.close();
