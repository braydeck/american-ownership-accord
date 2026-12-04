// Red team, FINDINGS 3.6 (2026-11-30): the Growth Tax as designed vs the Growth Tax with invested
// capital credited (base = EV rise minus net new capital), run through the engine in memory.
// Engine files are not edited. Writes scripts/output/redteam-growth-tax-credit.json.
//
// Two effects per design:
//   1. Fund accrual and fiscal path. Crediting subtracts net new capital from each pool's Growth Tax
//      base. Net new capital = net private nonresidential fixed investment, 2.82% of GDP, 2015-2025
//      average (BEA NIPA 5.2.5 via FRED: PNFIA minus A753RC1A027NBEA, over GDPA), expressed per dollar
//      of EV using the engine's own EV/GDP.
//   2. Investment drag. A marginal project, valued by its private owners, replacing the end-state
//      formula in redteam-growth-tax-wedge.py (which assumed capital lasts until both stakes cap and
//      ignored discounting, so it is an upper bound). Owners hold s(t) = 1 - fA(t) - fW(t) of the
//      firm, taken from the engine's own ownership paths. Under the current design the project's own
//      value is taxed: the fund gets tau = 0.21 x 0.8 (codetermination credits offset 20%,
//      creditCapFrac) of each dollar invested, gets less as the project depreciates, and gives the
//      rest back when the firm reaches the 21% cap, since the cap date simply arrives sooner. Under
//      crediting the project's own value is not taxed; the rising s(t) drift remains in both.
//      Retained-earnings projects bear the drift (owners give up s(t0) of a dividend, get s(t) of the
//      returns); debt-financed projects at a normal return leave nothing extra to equity, so they bear
//      only the Growth Tax piece.
//   Inputs: owner discount rate 7% nominal (4.5% real plus the engine's 2.5% inflation); depreciation
//   9.1% (BEA Fixed Assets: nonresidential depreciation 2024 $3.20T over average net stock $35.3T,
//   FRED A753RC1A027NBEA, K1NTOTL1ES000). GDP mapping and cases as in redteam-growth-tax-wedge.py:
//   0.2% of GDP per 1% of user cost (Chodorow-Reich, Zidar and Zwick 2024), capital adjusting 15%/yr.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const NET_INVEST_GDP = 0.0282, R = 0.07, DELTA = 0.091, TAU = 0.21 * 0.8, LAM = 0.15, CAP_YEAR_FRAC = 0.20;

async function runEngine({ wedge = null, creditPerEv = 0, years = 80 } = {}) {
  globalThis.__RT_WEDGE = wedge; globalThis.__RT_K = creditPerEv;
  const s = await createServer({
    root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
    optimizeDeps: { noDiscovery: true, entries: [] },
    plugins: [{ name: 'gt-credit', transform(code, id) {
      if (!id.endsWith('/src/lib/fiscal-engine.js')) return;
      const swaps = [
        ["if (growthCase === 'high' && yr >= 20) level *= Math.pow(1.001, yr - 19);",
         "if (growthCase === 'high' && yr >= 20) level *= Math.pow(1.001, yr - 19);\n  if (globalThis.__RT_WEDGE) level *= 1 + (globalThis.__RT_WEDGE[yr] ?? 0);"],
        ['Math.max(0, v - Math.max(...poolHist[i]))', 'Math.max(0, v - Math.max(...poolHist[i]) - globalThis.__RT_K * v)'],
        ['Math.max(0, evInc - hwmInc)', 'Math.max(0, evInc - hwmInc - globalThis.__RT_K * evInc)'],
        ['Math.max(0, evEnt - hwmEnt)', 'Math.max(0, evEnt - hwmEnt - globalThis.__RT_K * evEnt)'],
      ];
      for (const [a, b] of swaps) { if (!code.includes(a)) throw new Error(`anchor not found: ${a}`); code = code.replace(a, b); }
      return code;
    } }],
  });
  const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
  const rows = F.runFiscalSimulation({ ...F.BASE_PARAMS }, years).rows;
  await s.close();
  return rows;
}

// Required gross return rho for a project begun in year t0; returns ln((rho+d)/(r+d)).
function logUserCost(t0, share, taxed, capYear, financing) {
  const s = (t) => share[Math.min(t, share.length - 1)];
  let A = 0, B = 0, refunds = 0; // benefit = A*rho + B
  for (let k = 1; k <= 200; k++) {
    const t = t0 + k, K = Math.pow(1 - DELTA, k - 1), D = Math.pow(1 + R, -k);
    if (financing === 'internal') { A += s(t) * K * D; B += s(t) * DELTA * K * D; }
    else { A += s(t) * K * D; B -= s(t) * R * K * D; }
    if (taxed && t < capYear) refunds += s(t) * TAU * DELTA * K * D;
  }
  let issuance = 0;
  if (taxed && t0 < capYear) {
    const n = capYear - t0;
    issuance = s(t0) * TAU - refunds - s(capYear) * TAU * Math.pow(1 - DELTA, n) * Math.pow(1 + R, -n);
  }
  const cost = (financing === 'internal' ? s(t0) : 0) + issuance;
  const rho = (cost - B) / A;
  return Math.log((rho + DELTA) / (R + DELTA));
}

function gdpPath(share, taxed, capYear, financing, eps, years = 80) {
  const g = [0];
  for (let t = 1; t <= years; t++) {
    const lu = financing === 'blend'
      ? 0.5 * (logUserCost(t, share, taxed, capYear, 'internal') + logUserCost(t, share, taxed, capYear, 'debt'))
      : logUserCost(t, share, taxed, capYear, financing);
    g.push(g[t - 1] + LAM * (-eps * lu - g[t - 1]));
  }
  return g;
}

// Fund value and cash, in trillions of FY2025 dollars (deflated by the engine's price level).
const real = (x, key) => +(x[key] / x.priceLevel).toFixed(2);
const fundStats = (rows) => ({
  fundNavReal: Object.fromEntries([10, 20, 30, 35].map((y) => [`y${y}`, real(rows[y - 1], 'fundNav')])),
  fundCashReal1to35: +rows.slice(0, 35).reduce((a, x) => a + x.amcfCashFlow / x.priceLevel, 0).toFixed(2),
  scripReal1to35: +rows.slice(0, 35).reduce((a, x) => a + x.amcfNetScrip / x.priceLevel, 0).toFixed(2),
});
const ownership = (rows) => [1, ...rows.map((x) => 1 - (x.amcfOwnershipPct + x.workerOwnershipPct) / 100)];
const capYearOf = (rows) => (rows.findIndex((x) => x.amcfOwnershipPct / 100 >= CAP_YEAR_FRAC) + 1) || rows.length;

const base = await runEngine();
const k = NET_INVEST_GDP * base[0].nominalGdp / base[0].totalEV;
const cred = await runEngine({ creditPerEv: k });

const designs = {
  current: { rows: base, taxed: true, credit: 0 },
  credited: { rows: cred, taxed: false, credit: k },
};
const CASES = { low: ['debt', 0.125], central: ['blend', 0.2], high: ['internal', 0.25] };
const pct = (v) => +(v * 100).toFixed(2);
const out = { inputs: { NET_INVEST_GDP, creditPerEv: +k.toFixed(5), R, DELTA, TAU, LAM }, designs: {} };

for (const [name, d] of Object.entries(designs)) {
  const share = ownership(d.rows), capYear = capYearOf(d.rows);
  const pick = (r, key) => ({ y10: r[9][key], y20: r[19][key], y25: r[24][key], y30: r[29][key], y35: r[34][key] });
  const res = {
    fundCapYear95pct: capYear,
    amcfOwnershipPct: pick(d.rows, 'amcfOwnershipPct'),
    growthTaxBaseShareCredited: +(k * d.rows[0].totalEV / d.rows[0].evGrowth).toFixed(3),
    noDrag: { debtToGdp: pick(d.rows, 'debtToGdp'), peak: Math.max(...d.rows.slice(0, 35).map((x) => x.debtToGdp)), ...fundStats(d.rows) },
    cases: {},
  };
  for (const [cname, [fin, eps]] of Object.entries(CASES)) {
    const g = gdpPath(share, d.taxed, capYear, fin, eps);
    const rows = await runEngine({ wedge: g, creditPerEv: d.credit, years: 35 });
    res.cases[cname] = {
      gdpEffectPct: { y1: pct(g[1]), y5: pct(g[5]), y10: pct(g[10]), y20: pct(g[20]), y30: pct(g[30]) },
      gdpPathByYear: g.slice(0, 81).map((v) => +v.toFixed(5)), // fraction of GDP, index = year
      debtToGdp: pick(rows, 'debtToGdp'),
      peak: Math.max(...rows.slice(0, 35).map((x) => x.debtToGdp)),
      ...fundStats(rows),
    };
  }
  out.designs[name] = res;
}
writeFileSync('scripts/output/redteam-growth-tax-credit.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
