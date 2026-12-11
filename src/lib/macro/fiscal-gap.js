// Fiscal gaps of the public perimeter (docs/framework.md section 2.3). Reporting only: they read
// publicPerimeter years and the engine's perimeter record (res.macroState.perimeter) and change nothing.
//
// fiscalGap35 is the reported measure (Brayden, 2026-12-11): the permanent change in the primary
// balance, as a share of GDP from Year 1, that brings net financial worth to a target at Year T = 35
// (the 75-year convention of Treasury's Financial Report of the U.S. Government, on the scored horizon).
// With the definitions below, sum_{t=1..T} D_t PB_t telescopes to N_T D_T - N_0, and a constant x of GDP
// added to every year's primary balance raises N_T D_T by x PV_1..T(Y), so
//   gap = (N*_T - N_T) D_T / PV_1..T(Y),   PV_1..T(Y) = sum_{t=1..T} D_t Y_t.
//   gap35ToYear0Share: N*_T = (N_0 / Y_0) Y_T, net financial worth back at its Year-0 share of GDP
//     (the headline; N_0 / Y_0 is public-sector.js nfwGdpYear0, the same on both paths);
//   gap35ToZero: N*_T = 0 (the earlier gapThroughHorizon).
// Positive = tightening needed; negative = room to loosen.
//
// fiscalGap below, the infinite-horizon gap, stays in the code but is out of the reports (framework
// section 2.3).
// Infinite-horizon fiscal gap of the public perimeter (docs/framework.md section 2.3; Auerbach,
// Gokhale and Kotlikoff 1991; the gap form of Auerbach 1994 and Auerbach and Gale): the permanent change
// in the primary balance, as a share of GDP from Year 1 on, that makes the present value of all future
// primary balances equal to the perimeter's net financial liabilities. Positive = tightening needed;
// negative = room to loosen. Reporting only: reads publicPerimeter years and the engine's perimeter
// record (res.macroState.perimeter), changes nothing in the engine.
//
// Definitions, for one path (Accord or current law), nominal $:
//   N_t  net financial worth of the perimeter at the end of year t (public-sector.js), Y_t nominal GDP;
//   i_t  the discount rate: the path's own effective Treasury rate (interest over debt held by the public
//        at the start of the year; option discount 'market': the path's market rate instead);
//   D_t  = prod_{s<=t} 1 / (1 + i_s);
//   PB_t = N_t - (1 + i_t) N_{t-1}, the primary balance: every change in net financial worth other than
//        the Treasury-rate return on the net position (so the tranche's equity return above the Treasury
//        rate, revaluations and the perimeter's other flows count as primary).
// Through the horizon T (35, the scored years) the sum of D_t PB_t telescopes to N_T D_T - N_0, so
//   gap = (-N_T D_T - PV_tail(PB)) / (PV_1..T(Y) + PV_tail(Y)).
// After T (framework section 2.3 does not say; the standard extension, options in brackets):
//   primary balance held at its Year-T share of GDP [extend 'mean5': its Years T-4..T mean];
//   GDP growing at its Year-T rate and discounted at the Year-T rate i_T [tail 'mean10': the Years
//   T-9..T means of growth and of i; tail 'currentLaw': current law's Year-T growth and rate on both
//   paths, one long-run r - g for both], so PV_tail(Y) = Y_T D_T (1 + g) / (i - g).
// The infinite-horizon gap is defined only when i > g on the tail; otherwise it is reported as null with
// the reason (the present value of GDP diverges and any constant primary balance is sustainable).
// Also reported: the gap from Year T + 1 on given N_T (the primary balance share needed after the
// horizon less the one held), and the gap through T alone (no tail).

const perimeterRecords = res => {
  const y = res.macroState?.perimeter;
  if (!y) throw new Error('fiscalGap needs a macro-core run (params.macroCoreOn)');
  return y;
};

// The path's discount rate in year t (a: the Accord): effective Treasury rate (interest over debt held
// by the public at the start of the year) or, discount 'market', the market rate.
const rateOfPath = (res, rec, discount) => (t, a) => {
  const r = rec[t];
  if (discount === 'market') return a ? r.rateMarket : res.rows[t - 1].macro.levels.clRateMarket;
  return a ? (r.debtStart > 0 ? r.interest / r.debtStart : r.rate) : (r.clDebtStart > 0 ? r.clInterest / r.clDebtStart : r.clRate);
};

// years: publicPerimeter(res, p).years (at least T of them); path: 'accord' | 'currentLaw';
// nfwGdpYear0: publicPerimeter(res, p).nfwGdpYear0. Each path discounts at its own effective rate.
export function fiscalGap35(res, years, path, nfwGdpYear0, opts = {}) {
  const T = opts.horizon ?? 35, discount = opts.discount ?? 'effective';
  if (years.length < T) throw new Error(`fiscalGap35: ${years.length} perimeter years, needs ${T}`);
  if (!Number.isFinite(nfwGdpYear0)) throw new Error('fiscalGap35: needs the Year-0 net financial worth share of GDP');
  const rateOf = rateOfPath(res, perimeterRecords(res), discount), A = path === 'accord';
  let D = 1, pvY = 0;
  for (let t = 1; t <= T; t++) { D /= 1 + rateOf(t, A); pvY += D * years[t - 1][path].nominalGdp; }
  const NT = years[T - 1][path].netFinancialWorth, YT = years[T - 1][path].nominalGdp;
  return { horizon: T, discount, nfwGdpYear0, netFinancialWorthGdpYearT: NT / YT,
    gap35ToYear0Share: (nfwGdpYear0 * YT - NT) * D / pvY, gap35ToZero: -NT * D / pvY };
}

export function fiscalGap(res, years, path, opts = {}) {
  const T = opts.horizon ?? 35, extend = opts.extend ?? 'lastYear', tail = opts.tail ?? 'lastYear', discount = opts.discount ?? 'effective';
  if (years.length < T) throw new Error(`fiscalGap: ${years.length} perimeter years, needs ${T}`);
  const rec = perimeterRecords(res), A = path === 'accord';
  const N = t => years[t - 1][path].netFinancialWorth, Y = t => years[t - 1][path].nominalGdp;
  const rateOf = rateOfPath(res, rec, discount);
  const rateAt = t => rateOf(t, A);
  const i = [0], D = [1], g = [0];
  for (let t = 1; t <= T; t++) { i[t] = rateAt(t); D[t] = D[t - 1] / (1 + i[t]); g[t] = t > 1 ? Y(t) / Y(t - 1) - 1 : null; }
  const pb = t => N(t) - (1 + i[t]) * N(t - 1);
  const pbShare = extend === 'mean5' ? [0, 1, 2, 3, 4].reduce((s, k) => s + pb(T - k) / Y(T - k), 0) / 5 : pb(T) / Y(T);
  const mean = (f, n) => Array.from({ length: n }, (_, k) => f(T - k)).reduce((s, v) => s + v, 0) / n;
  const clG = () => years[T - 1].currentLaw.nominalGdp / years[T - 2].currentLaw.nominalGdp - 1;
  const gT = tail === 'mean10' ? mean(t => g[t], 10) : tail === 'currentLaw' ? clG() : g[T];
  const iT = tail === 'mean10' ? mean(t => i[t], 10) : tail === 'currentLaw' ? rateOf(T, false) : i[T];
  let pvY = 0; for (let t = 1; t <= T; t++) pvY += D[t] * Y(t);
  const through = -N(T) * D[T] / pvY;
  const base = { horizon: T, discount, extend, tail, tailGrowth: gT, tailRate: iT, rMinusG: (1 + iT) / (1 + gT) - 1, primaryBalanceShareHeld: pbShare,
    netFinancialWorthGdpYearT: N(T) / Y(T), gapThroughHorizon: through };
  if (![gT, iT, pbShare, through].every(Number.isFinite)) return { ...base, gap: null, gapAfterHorizon: null, undefinedReason: 'non-finite path values' };
  if (!(iT > gT)) return { ...base, gap: null, gapAfterHorizon: null, undefinedReason: 'r <= g after the horizon: the present value of GDP diverges' };
  const tailY = Y(T) * D[T] * (1 + gT) / (iT - gT);
  return { ...base, gap: (-N(T) * D[T] - pbShare * tailY) / (pvY + tailY),
    gapAfterHorizon: -N(T) * (iT - gT) / ((1 + gT) * Y(T)) - pbShare, undefinedReason: null };
}

// The standard version and one alternative per choice section 2.3 leaves open.
export const FISCAL_GAP_CASES = {
  standard: {}, extendMean5: { extend: 'mean5' }, tailMean10: { tail: 'mean10' }, tailCurrentLaw: { tail: 'currentLaw' }, discountMarket: { discount: 'market' },
};
export const fiscalGapCases = (res, years, path, cases = FISCAL_GAP_CASES) => Object.fromEntries(Object.entries(cases).map(([k, o]) => [k, fiscalGap(res, years, path, o)]));

// Draws summary of one gap: values are a share of GDP, null where the gap is undefined (the infinite-
// horizon gap with r <= g after the horizon), or Infinity where the path crossed the market-access threshold (or failed)
// before the horizon end and ranks worst. Percentiles over the defined and crossed draws, in % of GDP.
export function fiscalGapDrawsSummary(values) {
  const n = values.length, ranked = values.filter(v => v != null).map(v => v === Infinity ? 1e300 : v * 100).sort((a, b) => a - b);
  const q = p => { if (!ranked.length) return null; const h = (ranked.length - 1) * p, lo = Math.floor(h), v = ranked[lo] + (ranked[Math.min(lo + 1, ranked.length - 1)] - ranked[lo]) * (h - lo); return v > 1e299 ? 'crossed' : Math.round(v * 100) / 100; };
  return { p10: q(0.1), p50: q(0.5), p90: q(0.9), undefinedShare: Math.round(values.filter(v => v == null).length / n * 1e4) / 1e4,
    crossedShare: Math.round(values.filter(v => v === Infinity).length / n * 1e4) / 1e4, shareAtOrBelowZero: Math.round(values.filter(v => v != null && v <= 0).length / n * 1e4) / 1e4 };
}
