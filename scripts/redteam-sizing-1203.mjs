// Red team, 2026-12-04: sizing inputs behind the 2026-12-03 rulings (inheritance.js, retirement.js).
// Each unsourced input [U] is varied alone; output is revenue (% of GDP) and Year-35 debt against the
// working-tree engine. Engine, inheritance.js and retirement.js are not edited: in-memory vite transforms.
//
// Inheritance (inheritance.js):
//   te   TRANSFER_ELASTICITY 0.15, response of reported transfers to the net-of-tax share. Literature (Schratzenstaller
//        2025, Economic Analysis and Policy 85:238-260, Tables 1-3): Germany bunching 0.02 (Sommer 2017), below 0.1
//        (Glogowsky 2021); US reported estates 0.1 (Joulfaian 2006), 0.16 (Kopczuk and Slemrod 2001); France life
//        insurance 0.23-0.36 (Goupille-Lebret and Infante 2018). Sweden 1.5 (Escobar, Ohlsson and Selin) is shifting
//        into untaxed gifts, which the Accord taxes, so it does not apply. Tested 0.05, 0.30.
//   gi   gift recipients' income $79,000 (the P50 group's). Tested $40,000 and $150,000.
//   Exemption splits (half of gifts under $5,000; half of gifts to children 18-24) are arithmetic below.
// Retirement (retirement.js):
//   rc   response of new contributions, (1 - rate)^0.15. A contribution not made is paid as wages or saved
//        elsewhere and taxed as income either way, so the income base does not shrink unless pay does (the
//        engine's labor channel covers that). Chetty, Friedman, Leth-Petersen, Nielsen and Olsen (2014, QJE):
//        cutting the Danish pension subsidy moved savings between accounts and left total saving almost unchanged.
//        Tested 0 (no loss).
//   re   response of earnings on new money, same form. Money moved to taxable accounts is taxed too. Tested 0.
//   nr   nominal return on balances 6%. Tested 5% and 7%.
//   ts   share of the return taxed in the year earned (interest, dividends, realized gains) 0.5. Tested 0.35, 0.65.
//   ri   retiree's income for the lost withdrawal tax, $60,000. Tested $40,000 and $90,000 (the schedule is flat at
//        2.2% through $100K, so neither moves anything).
//   cr   contributor-weighted rate, 0.411 as built: each AGI class is priced at one income ($140K, $350K), but the
//        schedule rises from 2.2% at $100K to 61% at $300K, and most returns in the $200K-$1M class (40% of
//        contributions) sit at $200-300K. Integrated over each class (bracket rows below $200K, Pareto 2.4 above,
//        fitted to 1.0M of 9.0M returns over $200K being over $500K), weighted per return, by sqrt(AGI) or by AGI:
//        0.360, 0.370, 0.380 (health contribution included).
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const G = 'globalThis.__S';
const PATCH = {
  '/src/lib/inheritance.js': [
    ['const kept = r => Math.pow(1 - r, TRANSFER_ELASTICITY);', `const kept = r => Math.pow(1 - r, ${G}?.te ?? TRANSFER_ELASTICITY);`],
    ['rateOn(sched, p, GIFT_RECIPIENT_INCOME, x)', `rateOn(sched, p, ${G}?.gi ?? GIFT_RECIPIENT_INCOME, x)`],
  ],
  '/src/lib/retirement.js': [
    ['const kept = r => Math.pow(Math.max(0.05, 1 - r), 0.15);', `const kept = (r, e = 0.15) => Math.pow(Math.max(0.05, 1 - r), e);`],
    ['export function contributorRate(p) {', `export function contributorRate(p) {\n  if (${G}?.cr != null) return ${G}.cr;`],
    ["const retireeRate = accordMarginalRate(60e3, 0, scheduleOf(p))", `const NR = ${G}?.nr ?? NOMINAL_RETURN, TS = ${G}?.ts ?? TAXED_RETURN_SHARE, RC = ${G}?.rc ?? 0.15, RE = ${G}?.re ?? 0.15;\n    const retireeRate = accordMarginalRate(${G}?.ri ?? 60e3, 0, scheduleOf(p))`],
    ['out.contribTax = rate * NEW_CONTRIB_GDP * kept(rate);', 'out.contribTax = rate * NEW_CONTRIB_GDP * kept(rate, RC);'],
    ['out.earningsTax = (rate + 0.124) * NOMINAL_RETURN * TAXED_RETURN_SHARE * state.balance * kept(rate + 0.124);', 'out.earningsTax = (rate + 0.124) * NR * TS * state.balance * kept(rate + 0.124, RE);'],
    ['state.balance = (state.balance * (1 + NOMINAL_RETURN * (1 - TAXED_RETURN_SHARE * (rate + 0.124)) - WITHDRAW_RATE) + NEW_CONTRIB_GDP * kept(rate) * (1 - rate)) / (1 + nomGrowth);',
     'state.balance = (state.balance * (1 + NR * (1 - TS * (rate + 0.124)) - WITHDRAW_RATE) + NEW_CONTRIB_GDP * kept(rate, RC) * (1 - rate)) / (1 + nomGrowth);'],
  ],
};
const s = await createServer({
  root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'sizing-1203', transform(code, id) {
    const key = Object.keys(PATCH).find((k) => id.split('?')[0].endsWith(k));
    if (!key) return;
    for (const [a, b] of PATCH[key]) {
      const n = code.split(a).length - 1;
      if (n !== 1) throw new Error(`anchor found ${n} times in ${key}: ${a.slice(0, 70)}`);
      code = code.replace(a, b);
    }
    return code;
  } }],
});
const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
const INH = await s.ssrLoadModule('/src/lib/inheritance.js');
const P = F.BASE_PARAMS;
const pg = (r, k) => +(r[k] / r.nominalGdp * 100).toFixed(3);
function run(label, S, extra = {}) {
  globalThis.__S = S;
  const rows = F.runFiscalSimulation({ ...P, ...extra }, 35).rows;
  const inh = INH.inheritanceTax({ ...P, ...extra });
  globalThis.__S = undefined;
  const at = (y) => rows[y - 1];
  return { label, growthCase: extra.growthCase ?? 'central', debtY35: at(35).debtToGdp, peak: +Math.max(...rows.map((x) => x.debtToGdp)).toFixed(1),
    inheritancePctGdp: { y1: pg(at(1), 'inheritanceRev'), y35: pg(at(35), 'inheritanceRev') }, inheritanceRate: +inh.inheritanceRate.toFixed(3), giftRate: +inh.giftRate.toFixed(3),
    retirementPctGdp: { y1: pg(at(1), 'retirementRev'), y10: pg(at(10), 'retirementRev'), y35: pg(at(35), 'retirementRev') } };
}
const CASES = [
  ['inheritance response 0.05 (German bunching)', { te: 0.05 }], ['inheritance response 0.30 (French life insurance)', { te: 0.30 }],
  ['gift recipients at $40,000', { gi: 40e3 }], ['gift recipients at $150,000', { gi: 150e3 }],
  ['no contribution response', { rc: 0 }], ['no response of earnings on new money', { re: 0 }], ['no response, contributions or earnings', { rc: 0, re: 0 }],
  ['return 5%', { nr: 0.05 }], ['return 7%', { nr: 0.07 }], ['taxed share of return 0.35', { ts: 0.35 }], ['taxed share of return 0.65', { ts: 0.65 }],
  ['retiree at $40,000', { ri: 40e3 }], ['retiree at $90,000', { ri: 90e3 }],
  ['both retirement fixes: rate 0.370, no response', { cr: 0.370, rc: 0, re: 0 }],
  ['contributor rate integrated 0.360', { cr: 0.360 }], ['contributor rate integrated 0.370', { cr: 0.370 }], ['contributor rate integrated 0.380', { cr: 0.380 }],
];
const out = { notes: 'Year-35 debt differences against the working-tree engine (BASE_PARAMS) in the same growth case.', runs: [] };
for (const gc of ['central', 'low']) {
  const extra = { growthCase: gc };
  const base = run('engine as built', {}, extra); out.runs.push(base);
  for (const [label, S] of CASES) { const r = run(label, S, extra); r.dY35 = +(r.debtY35 - base.debtY35).toFixed(1); out.runs.push(r); }
}
// Exemption splits [U]: the $2,000 floor removes half of gifts under $5,000 ($12.45B) and tuition and medical bills
// paid directly remove half of gifts to children 18-24 ($8.3B), 2021 dollars over 2021 GDP $23,745.8B.
const base = out.runs[0];
out.exemptionSplits = { removedBasePctGdp: +((12.45 + 8.3) / 23745.8 * 100).toFixed(3),
  revenueAtGiftRatePctGdp: +((12.45 + 8.3) / 23745.8 * 100 * base.giftRate).toFixed(3),
  note: 'If none of those gifts were exempt, revenue rises by about this much; if all were, it falls by the same.' };
writeFileSync('scripts/output/redteam-sizing-1203.json', JSON.stringify(out, null, 2));
for (const r of out.runs) console.log(r.growthCase, '|', r.label, '| Y35', r.debtY35, 'd', r.dY35 ?? 0, '| inh', r.inheritancePctGdp, r.inheritanceRate, r.giftRate, '| ret', r.retirementPctGdp);
console.log(out.exemptionSplits);
await s.close();
