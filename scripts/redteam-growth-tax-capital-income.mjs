// Red team, Growth Tax item 4.2 (2026-12-04; plan in docs/handoffs/red-team/growth-tax-plan.md).
// The income-tax base is fixed brackets scaled by nominal GDP (income-tax.js incomeTaxRevenue,
// incomeTaxSplitForFiscal). As the AMCF and worker trusts come to hold about 40% of corporate
// equity and of the pass-through base, the engine pays them their share of payouts as cash
// (fiscal-engine.js amcfCashFlow, workerDividends) and still taxes the same payouts as private
// filers' income. Engine files are not edited; in-memory vite transforms.
//
// Per year t and bracket b, filers' AGI is scaled by
//   1 - [AGI_b*div_b*(1 - (1 - own_t)*payoutMult_t) + PT_t*ptWeight_b - ADD_t*wageWeight_b] / AGI_b
//   div_b, pt_b: ordinary dividends and partnership + S corporation net income over AGI, IRS SOI
//     Table 1.4, tax year 2022 (22in14ar.xls, fetched 2026-12-04; scripts/output/redteam-growth-tax-soi-shares.json).
//   own_t: AMCF + worker-trust share of corporate value (engine rows). Private filers' dividends
//     fall in proportion, whoever holds the rest (taxable, retirement or foreign accounts).
//   payoutMult_t: 'flat' 1; 'rise' the engine's own payout path over Year 1 (6.2% to 8.2% of GDP),
//     all as dividends (upper end: some of the rise would be buybacks, taxed as later gains).
//   PT_t: the trusts' cash from the pass-through stake as the engine pays it: pass-through share of
//     enterprise value (0.368 of 3.548 x GDP at Year 0) x (AMCF domestic stake + worker equity) x
//     the engine's payout yield. Spread by each bracket's share of pass-through income. This keeps
//     the removal equal to what the engine credits the trusts; a pro-rata claim on K-1 profits
//     would be larger on both sides (owners' labor in pass-through profits: Smith, Yagan, Zidar
//     and Zwick 2019, QJE).
//   ADD_t: income the Accord adds to filers that the base also omits: worker profit-sharing cash
//     (a third of worker-trust dividends), spread by wages (SOI col. 6). Worker Equity Fund
//     dividends are not added: the fund buys its assets from private holders, so its dividends
//     replace dividends those holders would have reported. The same holds in reverse for the AMCF's
//     diversified pool and reinvested citizen dividends, which this script does not remove (so the
//     removal is a lower bound on that count).
// Capital gains are left for item 4.6, where enactment pricing sets the private gains path.
import { createServer } from 'vite';
import { readFileSync, writeFileSync } from 'node:fs';

const SOI = JSON.parse(readFileSync('scripts/output/redteam-growth-tax-soi-shares.json', 'utf8'));
const s = await createServer({
  root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'growth-tax-capital-income', transform(code, id) {
    const sub = (a, b) => { const n = code.split(a).length - 1; if (n !== 1) throw new Error(`anchor x${n}: ${a.slice(0, 60)}`); code = code.replace(a, b); };
    if (id.endsWith('/src/lib/income-tax.js')) {
      sub('const pts = POINTS[BRACKETS.indexOf(b)] ?? [meanAgi];',
        'const pts = (POINTS[BRACKETS.indexOf(b)] ?? [meanAgi]).map(v => v * (globalThis.__CI?.[BRACKETS.indexOf(b)] ?? 1));');
      return code;
    }
    if (id.endsWith('/src/lib/fiscal-engine.js')) {
      sub('const incomeTaxSplit = incomeTaxSplitForFiscal({', 'globalThis.__CI = globalThis.__CIY ? globalThis.__CIY[yr - 1] : null;\n    const incomeTaxSplit = incomeTaxSplitForFiscal({');
      sub('const deferredIncomeTax = ', 'globalThis.__CI = null;\n    const deferredIncomeTax = ');
      return code;
    }
  } }],
});
const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
const IT = await s.ssrLoadModule('/src/lib/income-tax.js');
const { BRACKETS } = await s.ssrLoadModule('/src/lib/brackets.js');
const P = F.BASE_PARAMS, REF = IT.INCOME_REF_GDP;
const PASS_SHARE = P.passThroughEquityGdp / ((P.startingEvRatio + P.financialEquityGdp) * (1 + P.revaluationPct) + P.passThroughEquityGdp);
const agi = BRACKETS.map((b) => b.agi);
const ptPos = SOI.map((x, i) => Math.max(0, x.pt) * agi[i]), ptSum = ptPos.reduce((a, v) => a + v, 0);
const r1 = (x) => +x.toFixed(1), r2 = (x) => +x.toFixed(2);

function factors(rows, { payout, offsets }) {
  return rows.map((x, t) => {
    const g = x.nominalGdp, own = (x.amcfOwnershipPct + x.workerOwnershipPct) / 100, yld = x.combinedYield / 100;
    const yr = t + 1, payoutGdp = P.payoutGdpStart + (P.payoutGdpMature - P.payoutGdpStart) * Math.min(yr / 20, 1);
    const mult = payout === 'rise' ? payoutGdp / P.payoutGdpStart : 1;
    const ptCash = PASS_SHARE * (x.fundDomestic + x.workerEquity) * yld / g * REF;
    const add = offsets ? x.workerProfitShare / g * REF : 0;
    const lost = { div: 0, pt: 0, add: 0 };
    const f = agi.map((a, i) => {
      const lDiv = a * SOI[i].div * (1 - (1 - own) * mult), lPt = ptCash * ptPos[i] / ptSum, lAdd = add * SOI[i].wageShareOfTotal;
      lost.div += lDiv; lost.pt += lPt; lost.add += lAdd;
      return 1 - (lDiv + lPt - lAdd) / a;
    });
    return { f, lostPctGdp: { div: lost.div / REF * 100, pt: lost.pt / REF * 100, add: lost.add / REF * 100 } };
  });
}

function run(label, opts, extra = {}) {
  const base = F.runFiscalSimulation({ ...P, ...extra }, 35).rows;
  if (!opts) return summarize(label, base, null, extra);
  const fx = factors(base, opts);
  globalThis.__CIY = fx.map((x) => x.f);
  const rows = F.runFiscalSimulation({ ...P, ...extra }, 35).rows;
  globalThis.__CIY = null;
  return summarize(label, rows, fx, extra);
}
function summarize(label, rows, fx, extra) {
  const at = (y) => rows[y - 1];
  const rev = (y) => (at(y).incomeTax + at(y).capGainsTax + at(y).payrollFix + at(y).healthContribution) / at(y).nominalGdp * 100;
  return { label, growthCase: extra.growthCase ?? 'central',
    debt: { y10: at(10).debtToGdp, y20: at(20).debtToGdp, y30: at(30).debtToGdp, y35: at(35).debtToGdp },
    peak: r1(Math.max(...rows.map((x) => x.debtToGdp))),
    incomeBasedRevPctGdp: { y10: r2(rev(10)), y35: r2(rev(35)) },
    prebateY30: Math.round(at(30).prebateRealPerCapita),
    ...(fx ? { netAgiRemovedPctGdp: Object.fromEntries([5, 10, 20, 35].map((y) => { const l = fx[y - 1].lostPctGdp; return [`y${y}`, { dividends: r2(l.div), passThrough: r2(l.pt), added: r2(l.add) }]; })) } : {}) };
}

const out = { notes: 'Engine baseline is BASE_PARAMS on the working tree of 2026-12-04, before the 12-03 retune lands. Effects are differences from the engine row in the same growth case.', runs: [] };
for (const gc of [undefined, 'low']) {
  const ex = gc ? { growthCase: gc } : {};
  out.runs.push(run('engine', null, ex));
  out.runs.push(run('double count only (flat payouts, no offsets)', { payout: 'flat', offsets: false }, ex));
  out.runs.push(run('flat payouts + offsets', { payout: 'flat', offsets: true }, ex));
  out.runs.push(run('payout rise + offsets (engine-consistent)', { payout: 'rise', offsets: true }, ex));
}
writeFileSync('scripts/output/redteam-growth-tax-capital-income.json', JSON.stringify(out, null, 2));
for (const r of out.runs) console.log(r.growthCase.padEnd(8), r.label.padEnd(46), JSON.stringify(r.debt), 'pk', r.peak, 'rev', JSON.stringify(r.incomeBasedRevPctGdp), 'prebate30', r.prebateY30, JSON.stringify(r.netAgiRemovedPctGdp ?? ''));
await s.close();
