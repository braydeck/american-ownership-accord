// Red team, follow-up to FINDINGS 4.7/4.8 (2026-12-04): how much the AMCF withdrawal assumption moves the fiscal path.
// The household model's withdrawal shares (AMCF_LIQ_BASE, src/lib/demographics.js, unsourced) average 47.6% of adults'
// grants; the engine applies 0.375 to all grants (children's are locked; adults are ~78% of people), times a decay
// 0.5 + 0.5*exp(-yr/15). Variants scale the 0.375 and switch off the decay. Runs on the ruled 4.1 basis.
// Engine files are not edited: in-memory vite transform with string anchors.
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';
import { FE_EQUITY_BASIS } from './lib/redteam-growth-tax-equity-basis.mjs';

const HOOK = [['const liqRate = 0.375 * (0.5 + 0.5 * Math.exp(-yr / 15));',
  'const liqRate = (globalThis.__LIQ?.base ?? 0.375) * (globalThis.__LIQ?.noDecay ? 1 : 0.5 + 0.5 * Math.exp(-yr / 15));']];
const s = await createServer({
  root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [{ name: 'withdrawals', transform(code, id) {
    if (!id.split('?')[0].endsWith('/src/lib/fiscal-engine.js')) return;
    for (const [a, b] of [...FE_EQUITY_BASIS, ...HOOK]) {
      const n = code.split(a).length - 1;
      if (n !== 1) throw new Error(`anchor found ${n} times: ${a.slice(0, 70)}`);
      code = code.replace(a, b);
    }
    return code;
  } }],
});
const F = await s.ssrLoadModule('/src/lib/fiscal-engine.js');
const P = F.BASE_PARAMS;
const pg = (r, k) => +(r[k] / r.nominalGdp * 100).toFixed(2);
function run(label, liq, extra = {}) {
  globalThis.__GT = { debtShare: 0.231, revalEquityOnly: true }; globalThis.__LIQ = liq;
  const rows = F.runFiscalSimulation({ ...P, ...extra }, 35).rows;
  globalThis.__GT = globalThis.__LIQ = undefined;
  const at = (y) => rows[y - 1];
  return { label, growthCase: extra.growthCase ?? 'central', debt: { y10: at(10).debtToGdp, y20: at(20).debtToGdp, y35: at(35).debtToGdp },
    peak: Math.max(...rows.map((x) => x.debtToGdp)),
    withdrawalsPctGdp: { y5: pg(at(5), 'citizenWithdrawals'), y20: pg(at(20), 'citizenWithdrawals'), y35: pg(at(35), 'citizenWithdrawals') },
    unitSalesPctGdp: { y10: pg(at(10), 'unitSaleProceeds'), y20: pg(at(20), 'unitSaleProceeds') } };
}
const out = { notes: 'Year-35 debt differences are against the 0.375-with-decay run in the same growth case.', runs: [] };
for (const gc of ['central', 'low']) {
  const extra = { growthCase: gc };
  const base = run('engine: 0.375, decaying', {}, extra);
  out.runs.push(base);
  for (const [label, liq] of [['half: 0.19, decaying', { base: 0.1875 }], ['1.5x: 0.56, decaying', { base: 0.5625 }], ['double: 0.75, decaying', { base: 0.75 }],
    ['0.375, no decay', { noDecay: 1 }], ['every adult grant sold (0.78), no decay', { base: 0.78, noDecay: 1 }], ['none withdrawn', { base: 0 }]]) {
    const r = run(label, liq, extra); r.dY35 = +(r.debt.y35 - base.debt.y35).toFixed(1); out.runs.push(r);
  }
}
writeFileSync('scripts/output/redteam-growth-tax-withdrawals.json', JSON.stringify(out, null, 2));
for (const r of out.runs) console.log(r.growthCase, '|', r.label, r.debt, 'peak', r.peak, 'wd', r.withdrawalsPctGdp, 'dY35', r.dY35 ?? 0);
await s.close();
