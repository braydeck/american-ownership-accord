// Red team, item 3: stress test of the engine's labor-supply channel (laborSupplyEffect,
// src/lib/fiscal-engine.js:327-364). Rebuilds the channel with switches, checks the rebuild against
// the engine's own laborLevel row, then changes one assumption at a time on the site defaults.
// Writes scripts/output/redteam-labor-supply.json.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const server = await createServer({ root: process.cwd(), logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const F = await server.ssrLoadModule('/src/lib/fiscal-engine.js');
const T = await server.ssrLoadModule('/src/lib/income-tax.js');
const H = await server.ssrLoadModule('/src/lib/health.js');
const { BRACKETS } = await server.ssrLoadModule('/src/lib/brackets.js');
const D = await server.ssrLoadModule('/src/lib/demographics.js');

// Engine constants copied from fiscal-engine.js (not exported): lines 280-283 and 302, 326.
const LABOR_SUB = [0.30, 0.20, 0.10], LABOR_INC = [-0.10, -0.05, 0], LABOR_SHARE = 0.65, PHASE = 5;
const CL_EMPLOYEE_PAYROLL = 0.0765, CL_PAYROLL_ABOVE_CAP = 0.0145;
const CL_PROGRAM_MARGINAL = [-0.05, -0.02, 0.06, 0.08, 0.05, 0.02, 0, 0, 0, 0, 0, 0, 0, 0, 0];

// Programs the prebate replaces, per person, by household income (demographics.js PROG_LOST over
// DEMOS hhSz, the same table household-model.js uses), interpolated linearly in income.
const PROG_PTS = ['B10', 'P10', 'P20', 'P30', 'P40', 'P50', 'P60', 'P70', 'P80', 'T10', 'T1']
  .map(k => [D.DEMOS[k].income, D.PROG_LOST[k] / D.DEMOS[k].hhSz]);
const progLostPerPerson = y => {
  if (y <= PROG_PTS[0][0]) return PROG_PTS[0][1];
  for (let i = 1; i < PROG_PTS.length; i++) if (y <= PROG_PTS[i][0]) {
    const [x0, v0] = PROG_PTS[i - 1], [x1, v1] = PROG_PTS[i];
    return v0 + (v1 - v0) * (y - x0) / (x1 - x0);
  }
  return 0;
};

// Options (all default to the engine's behavior):
//   sub, inc       elasticities (engine central 0.2 / −0.05)
//   share          output response per unit of labor (engine 0.65; 1.0 if capital adjusts fully)
//   tcSalience     share of the consumption-tax wedge workers respond to (engine 1)
//   netPrograms    subtract the programs the prebate replaces from the income gain (engine: not)
//   wageSupplement Worker Equity Fund units and profit-sharing paid per hour, as a share of pay
//   topElasticity  real labor response of filers above $200K (engine: none; their ETI cuts revenue only)
//   noCarbonTc     drop carbon from the wedge
//   convWage       employer premiums the Supplement converts to cash wages. true or 'both': the raise
//                  lifts pay per hour and, net of tax, income at fixed hours; 'hourly': pay per hour
//                  only; 'flat': income only (a salary bump that does not scale with hours).
//                  Income term per the healthcare-supplement session's check, 2026-11-15.
//                  (health.js:280-283, 331-333: compensation unchanged, cash wages rise by the
//                  employer contribution / 1.0765, half in Year 1, all from Year 2). Engine: the
//                  8.04% contribution is in the wedge and the matching raise is not.
function labor(p, realIdx, gdpPcIdx, yr, o = {}) {
  const i = { low: 0, central: 1, high: 2 }[p.growthCase] ?? 1;
  const sub = o.sub ?? LABOR_SUB[i], incE = o.inc ?? LABOR_INC[i], share = o.share ?? LABOR_SHARE;
  const sched = T.accordSchedule({ brackets: p.incomeTaxBrackets ?? undefined,
    lowRate: p.incomeTaxLow, highRate: p.incomeTaxHigh, threshold: p.incomeTaxThreshold,
    riseEnd: p.incomeTaxRiseEnd, riseShape: p.incomeTaxRiseShape, floorRate: p.incomeTaxFloorRate });
  const vatEff = p.vatRate * 0.9 * F.consumptionTaxCoverage(p);
  const carbonEff = o.noCarbonTc ? 0 : F.carbonRevenueAtRate(p.carbonRate) * F.carbonDecayFactor(yr) / (F.PCE_GDP_SHARE * p.startingGdp * realIdx);
  const tc = (vatEff + carbonEff) * (o.tcSalience ?? 1);
  const prebate = p.prebatePerCapita * Math.pow(gdpPcIdx, p.prebateIndex ?? 0) / gdpPcIdx;
  const cdiv = F.carbonDividendPerCapita(p.carbonRate) * F.carbonDecayFactor(yr) / gdpPcIdx;
  const topFloor = T.etiTopFloor();
  let wSum = 0, sub_ = 0, inc_ = 0, wTop = 0, subTop = 0;
  const byBracket = [];
  BRACKETS.forEach((b, bi) => {
    const pts = T.bracketPoints(bi), mean = b.agi / b.filers;
    const ded = b.jFrac * p.incomeTaxExemptJoint + (1 - b.jFrac) * p.incomeTaxExemptSingle;
    let bw = 0, bs = 0, bi_ = 0;
    for (const agi of pts) {
      const top = agi > topFloor;
      if (top && !o.topElasticity) continue;
      const w = b.agi * (1 - b.cgShare) * agi / mean / pts.length;
      const aboveCap = agi / T.earnersPerFiler(b.jFrac) > T.SS_CAP_SNAPSHOT;
      const pay = aboveCap ? CL_PAYROLL_ABOVE_CAP : CL_EMPLOYEE_PAYROLL;
      const ssExtra = p.ssUncapOn && aboveCap ? T.SS_RATE / 2 : 0;
      const nCL = (1 - T.clMarginalRate(agi, b.jFrac) - CL_PROGRAM_MARGINAL[bi] - pay) / (1 + pay);
      const hc = p.healthSupplementOn && agi > p.healthContribExempt ? p.healthContributionRate : 0;
      const healthNet = p.healthSupplementOn ? hc * (agi - p.healthContribExempt)
        - H.workerPremiumPerFiler(bi) - H.nongroupPremiumPerFiler(bi) - H.oopPerFiler(bi) * H.costShareAbsorbed(p) : 0;
      const convShare = o.convWage && p.healthSupplementOn ? H.convertedWagePerFiler(bi) / (mean * (1 - b.cgShare)) * Math.min(1, yr / 2) : 0;
      const convHourly = o.convWage && o.convWage !== 'flat' ? convShare : 0;
      const convIncome = o.convWage && o.convWage !== 'hourly' ? convShare : 0;
      const nA = (1 - T.accordMarginalRate(agi, ded, sched) - pay - ssExtra - hc) / (1 + pay + ssExtra) / (1 + tc)
        * (1 + convHourly)
        * (1 + (typeof o.wageSupplement === 'function' ? o.wageSupplement(yr) : o.wageSupplement ?? 0));
      const s = Math.log(Math.max(0.05, nA) / Math.max(0.05, nCL));
      if (top) { wTop += w; subTop += w * s; continue; }
      const taxDelta = T.accordScheduleTax(agi, ded, sched) - b.effCL * agi + tc / (o.tcSalience ?? 1) * b.cRat * agi
        + (p.ssUncapOn ? T.SS_RATE * T.ssAboveCapBase(agi, b.jFrac) : 0) + healthNet;
      const lost = o.netPrograms ? progLostPerPerson(agi) * b.hhSz / gdpPcIdx : 0;
      const cwNet = convIncome * agi * (1 - b.cgShare) * (1 - T.accordMarginalRate(agi, ded, sched) - hc - pay) / (1 + tc);
      const dY = ((prebate + cdiv) * b.hhSz - lost - taxDelta + cwNet) / (agi * (1 - b.effCL - pay));
      wSum += w; sub_ += w * s; inc_ += w * dY;
      bw += w; bs += w * s; bi_ += w * dY;
    }
    if (bw) byBracket.push({ bracket: b.label, netWageChangePct: +((Math.exp(bs / bw) - 1) * 100).toFixed(1), incomeGainPct: +(bi_ / bw * 100).toFixed(1) });
  });
  const ramp = Math.min(1, yr / PHASE);
  const subPart = sub * sub_ / wSum, incPart = incE * inc_ / wSum;
  // Top filers enter output weighted by their share of all earnings in the rebuild.
  const topPart = o.topElasticity ? o.topElasticity * subTop / wTop : 0;
  const wAll = wSum + (o.topElasticity ? wTop : 0);
  const dL = (subPart + incPart) * wSum / wAll + topPart * (o.topElasticity ? wTop / wAll : 0);
  return { total: share * dL * ramp, substitution: share * subPart * (wSum / wAll) * ramp, income: share * incPart * (wSum / wAll) * ramp,
    top: share * topPart * (o.topElasticity ? wTop / wAll : 0) * ramp, topEarningsShare: wTop && o.topElasticity ? wTop / wAll : null,
    topNetWageChangePct: wTop ? (Math.exp(subTop / wTop) - 1) * 100 : null, byBracket, tc };
}

const p = { ...F.BASE_PARAMS };
const s = F.runFiscalSimulation(p, 35);
// Indexes the engine passes in (fiscal-engine.js:517-520): trend real GDP over starting GDP, and
// trend GDP per person including immigrants. The current-law path carries the trend.
const idx = y => {
  const r = s.rows[y - 1];
  const realIdx = r.clNominalGdp * 1e12 / r.priceLevel / p.startingGdp; // rows are in $ trillions
  const pcIdx = realIdx * p.startingPopulation / r.population;
  return [realIdx, pcIdx];
};
// The engine counts the converted-premium raise in both terms since red-team item 3.2 was ruled
// (Brayden, 2026-11-15). Pass { convWage: false } for the engine before that fix.
const ENGINE = { convWage: 'both' };
const at = (y, o = {}) => labor(p, ...idx(y), y, { ...ENGINE, ...o });

// Gate: the rebuild must match the engine's laborLevel row.
const gate = [5, 10, 30].map(y => ({ year: y, engine: +((s.rows[y - 1].laborLevel - 1) * 100).toFixed(3), rebuild: +(at(y).total * 100).toFixed(3) }));
const gateOk = gate.every(g => Math.abs(g.engine - g.rebuild) < 0.02);

const pct = v => v == null ? null : +(v * 100).toFixed(2);
const row = (label, o) => {
  const r10 = at(10, o), r30 = at(30, o);
  return { label, y10: pct(r10.total), y30: pct(r30.total), substitutionY30: pct(r30.substitution), incomeY30: pct(r30.income), topY30: pct(r30.top) };
};

// Worker Equity Fund units by hours plus profit-sharing, as a share of employee compensation:
// worker dividends at Year 30 over compensation of employees. Compensation 2025 $16,008.4B over GDP
// $30,861.3B (BEA NIPA Table 1.10 via FRED A033RC1A027NBEA and GDPA) = 0.519.
const COMP_GDP = 16008.4 / 30861.3;
const wefShare = y => { const r = s.rows[y - 1]; return r.workerDividends / (COMP_GDP * r.nominalGdp); }; // both $ trillions

const cases = [
  row('Engine (central)', {}),
  row('Substitution 0.1 (engine high case)', { sub: 0.1 }),
  row('Substitution 0.3 (engine low case)', { sub: 0.3 }),
  row('Income elasticity 0', { inc: 0 }),
  // Income elasticity evidence (red-team literature pass, 2026-11-14): Marinescu 2018 (NBER w24337)
  // review ≈ −0.10; Cesarini et al. 2017 (AER) lifetime MPE −0.11; Vivalt et al. (NBER w32719)
  // individual MPE ≈ −0.17, household ≈ −0.3 with partners; Golosov et al. 2024 (QJE) −0.5.
  row('Income elasticity −0.10', { inc: -0.10 }),
  row('Income elasticity −0.20', { inc: -0.20 }),
  row('Lost programs netted from the income gain', { netPrograms: true }),
  row('Workers respond to half the VAT and carbon wedge', { tcSalience: 0.5 }),
  row(`Worker fund units and profit-sharing count as pay (+${pct(wefShare(10))}% of compensation at Y10, +${pct(wefShare(30))}% at Y30)`, { wageSupplement: wefShare }),
  row('Output moves one-for-one with labor (capital adjusts)', { share: 1 }),
  row('Before item 3.2: no converted-premium raise', { convWage: false }),
  row('Converted employer premiums: raise in pay per hour only', { convWage: 'hourly' }),
  row('Converted employer premiums: flat salary bump, income only', { convWage: 'flat' }),
  row('Filers above $200K respond, elasticity 0.05', { topElasticity: 0.05 }),
  row('Filers above $200K respond, elasticity 0.10', { topElasticity: 0.10 }),
  row('Filers above $200K respond, elasticity 0.20', { topElasticity: 0.20 }),
];
// Revised central: the evidence-based income elasticity, programs netted, fund units as pay, and a
// small real response above $200K.
const revised = row('Revised central: inc −0.10, programs netted, fund units as pay, top 0.05', { inc: -0.10, netPrograms: true, wageSupplement: wefShare, topElasticity: 0.05 });
// Without the top-earner response (Brayden asked 2026-11-29 which parts of 3.2 to accept): the
// income elasticity, programs netted and fund units as pay only.
const revisedNoTop = row('Revised, no top response: inc −0.10, programs netted, fund units as pay', { inc: -0.10, netPrograms: true, wageSupplement: wefShare });
const harsh = row('Harsh: sub 0.3, inc −0.10, share 1.0, top 0.10', { sub: 0.3, inc: -0.10, share: 1, topElasticity: 0.10 });
const kind = row('Favorable: sub 0.1, programs netted, fund units as pay, half salience', { sub: 0.1, netPrograms: true, wageSupplement: wefShare, tcSalience: 0.5 });
const y30 = at(30);
const top = at(30, { topElasticity: 0.1 });

const out = {
  generated: new Date().toISOString().slice(0, 10),
  note: 'Labor-supply effect on real GDP, percent, site defaults. Engine: src/lib/fiscal-engine.js:327-364.',
  gate, gateOk,
  consumptionTaxWedgeY30Pct: pct(y30.tc),
  byBracketY30: y30.byBracket,
  topFilers: { earningsShareOfRebuild: pct(top.topEarningsShare), netWageChangeY30Pct: +top.topNetWageChangePct.toFixed(1) },
  workerFundShareOfCompY30Pct: pct(wefShare(30)),
  byBracketY30BeforeItem32: at(30, { convWage: false }).byBracket,
  cases, revised, revisedNoTop, harsh, kind,
};
writeFileSync('scripts/output/redteam-labor-supply.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1));
await server.close();
if (!gateOk) { console.error('GATE FAILED: rebuild does not match engine laborLevel'); process.exit(1); }
