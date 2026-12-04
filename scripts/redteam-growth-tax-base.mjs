// Red team, Growth Tax items 4.4 (what the base is) and 4.5 (inflation in the base), 2026-12-04.
// Plan: docs/handoffs/red-team/growth-tax-plan.md items 0 and 5. Engine files are not edited.
//
// Base split. Each year the rise in enterprise value is split into inflation (last year's value
// times the price-level rise) and real growth (the rest). The invested-capital credit (ruled
// 2026-11-30, 0.795% of EV) is net private nonresidential investment at its 2015-2025 average,
// when real GDP grew 2.5% a year. With enterprise value tracking GDP, firms must add capital in
// step with real output to keep capital per unit of output constant, so the investment the credit
// stands for rises and falls with real growth.
//   Variant 'credit scaled to real growth': credit = 0.795% of EV x (real GDP growth / 2.5%), floored at 0.
// Capital-output ratio check, BEA Fixed Assets via FRED (fetched 2026-12-04): current-cost net stock
// of private nonresidential fixed assets K1NTOTL1ES000 over GDPA, 2015-2024 average 1.24; net
// investment (PNFIA less A753RC1A027NBEA) 2.77% of GDP while real GDP (GDPCA) grew 2.53%, so
// each point of real growth came with 1.10 points of GDP in net investment. The engine's credit at
// 2.5% growth implies 0.795% x 3.55 / 2.5% = 1.13.
//
// Inflation. The engine holds inflation at 2.5% and enterprise value at a fixed multiple of nominal
// GDP, so value rises one for one with prices (Fisher). Runs at 1.5% and 3.5% inflation show how
// much of the Growth Tax is inflation and how the fund's path moves with it.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const FE = [
  ['const kCredit = p.growthTaxCapitalCredit;',
   'const kCredit = p.growthTaxCapitalCredit * (globalThis.__KG ? Math.max(0, (nominalGdp / priceLevel) / (prevNomGdp * (1 + p.inflationRate) / priceLevel) - 1) / globalThis.__KG : 1);'],
];
const s = await createServer({
  root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'growth-tax-base', transform(code, id) {
    if (!id.endsWith('/src/lib/fiscal-engine.js')) return;
    for (const [a, b] of FE) {
      const n = code.split(a).length - 1;
      if (n !== 1) throw new Error(`anchor found ${n} times: ${a.slice(0, 70)}`);
      code = code.replace(a, b);
    }
    return code;
  } }],
});
const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
const P = F.BASE_PARAMS;
const r1 = (x) => +x.toFixed(1), r2 = (x) => +x.toFixed(2), pct = (x) => +(x * 100).toFixed(1);

function run(label, extra = {}, kg = 0) {
  globalThis.__KG = kg;
  const prm = { ...P, ...extra };
  const rows = F.runFiscalSimulation(prm, 35).rows;
  globalThis.__KG = 0;
  const at = (y) => rows[y - 1], pg = (y, k) => r2(at(y)[k] / at(y).nominalGdp * 100);
  // Base split, nominal sums over Years 1-N, on the aggregate value path.
  const split = (N) => {
    let infl = 0, real = 0, credit = 0, gt = 0;
    for (let y = 1; y <= N; y++) {
      const x = at(y), prevEv = y > 1 ? at(y - 1).totalEV : null;
      if (prevEv == null) continue;
      const dEv = x.totalEV - prevEv, inf = prevEv * prm.inflationRate;
      const gReal = (x.nominalGdp / x.priceLevel) / (at(y - 1).nominalGdp / at(y - 1).priceLevel) - 1;
      infl += inf; real += dEv - inf;
      credit += x.totalEV * prm.growthTaxCapitalCredit * (kg ? Math.max(0, gReal) / kg : 1);
      gt += x.growthTax;
    }
    return { inflationShareOfRise: pct(infl / (infl + real)), realShareOfRise: pct(real / (infl + real)),
      creditShareOfReal: pct(credit / real), inflationShareOfBaseAfterCredit: pct(infl / (infl + real - credit)),
      growthTaxOverGrossBase: pct(gt / (prm.growthTaxRate * (infl + real - credit))) };
  };
  const realG = (y) => pct((at(y).nominalGdp / at(y).priceLevel) / (y > 1 ? at(y - 1).nominalGdp / at(y - 1).priceLevel : prm.startingGdp) - 1);
  const capYear = rows.find((x) => x.amcfOwnershipPct >= 20.9)?.year ?? '>35';
  return { label, growthCase: prm.growthCase, inflation: prm.inflationRate,
    debt: { y10: at(10).debtToGdp, y20: at(20).debtToGdp, y35: at(35).debtToGdp }, peak: r1(Math.max(...rows.map((x) => x.debtToGdp))),
    realGdpGrowthPct: { y2: realG(2), y5: realG(5), y10: realG(10), y15: realG(15), y20: realG(20), y30: realG(30), y35: realG(35) },
    realGdpGrowthAvgY2_20: r2(((at(20).nominalGdp / at(20).priceLevel) / (at(1).nominalGdp / at(1).priceLevel)) ** (1 / 19) * 100 - 100),
    evGdp: { y1: r2(at(1).totalEV / at(1).nominalGdp), y20: r2(at(20).totalEV / at(20).nominalGdp) },
    growthTaxPctGdp: { y2: pg(2, 'growthTax'), y10: pg(10, 'growthTax'), y20: pg(20, 'growthTax'), y30: pg(30, 'growthTax') },
    amcfOwnPct: { y10: at(10).amcfOwnershipPct, y20: at(20).amcfOwnershipPct, y35: at(35).amcfOwnershipPct }, amcfAtCapYear: capYear,
    fundNavPctGdp35: pg(35, 'fundNav'), unitSalePctGdp: { y10: pg(10, 'unitSaleProceeds'), y20: pg(20, 'unitSaleProceeds') },
    grantY30Real: Math.round(at(30).grantsPerCapita / at(30).priceLevel),
    // Share of shareholders' nominal return the Growth Tax takes: 21% x (value growth less credit) over
    // (payout yield + value growth), Year 10, before the cap.
    takeOfTotalReturnY10: (() => { const x = at(10), g = x.totalEV / at(9).totalEV - 1, yl = x.combinedYield / 100;
      return pct(prm.growthTaxRate * (g - prm.growthTaxCapitalCredit) / (yl + g)); })(),
    split20: split(20), split35: split(35) };
}

const out = { notes: 'Engine baseline is BASE_PARAMS on the working tree of 2026-12-04 at run time. Sizes are differences from the engine row in the same growth case.', runs: [] };
for (const gc of ['central', 'low']) {
  out.runs.push(run('engine', { growthCase: gc }));
  out.runs.push(run('credit scaled to real growth', { growthCase: gc }, 0.025));
}
for (const inf of [0.015, 0.035]) out.runs.push(run(`inflation ${+(inf * 100).toFixed(1)}%`, { inflationRate: inf }));
// Growth Tax's own share of the inflation effect on debt: the same runs with the Growth Tax at a
// near-zero rate (growthTaxRate > 0 keeps the engine's growth channels on).
out.growthTaxShareOfInflationEffect = (() => {
  const d = (inf, rate) => F.runFiscalSimulation({ ...P, inflationRate: inf, growthTaxRate: rate }, 35).rows[34].debtToGdp;
  const res = {};
  for (const inf of [0.015, 0.035]) {
    const on = r1(d(inf, P.growthTaxRate) - d(0.025, P.growthTaxRate)), off = r1(d(inf, 1e-9) - d(0.025, 1e-9));
    res[`inflation ${+(inf * 100).toFixed(1)}%`] = { y35DebtChangeAll: on, withoutGrowthTax: off, growthTaxPart: r1(on - off) };
  }
  return res;
})();
writeFileSync('scripts/output/redteam-growth-tax-base.json', JSON.stringify(out, null, 2));
for (const r of out.runs) console.log(JSON.stringify(r));
console.log(JSON.stringify(out.growthTaxShareOfInflationEffect));
await s.close();
