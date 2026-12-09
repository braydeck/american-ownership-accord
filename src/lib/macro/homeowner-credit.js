// Homeowner credit (ruled card 1, 2026-12-09; DECISIONS.md, 2026-12-09 top-end rulings entry). Runs
// in fiscal-engine.js under the macro core only (params.macroCoreOn and params.homeownerCreditOn).
//
// Rule as ruled: owners of a primary home at enactment get a personal credit equal to their Year-1
// land-tax loss (the capitalized fall in their home's land value), net of the existing land-tax
// credit's gain, up to $50,000. Each year it pays 60% of that owner's land-tax bill until the balance
// is used. It belongs to the owner: it carries to the next home bought and to a surviving spouse. An
// owner aged 65 or over who sells and does not buy again receives the remaining balance in cash on
// the schedule it would have been used, 60% of the last bill each year. Otherwise it lapses 3 years
// after a sale with no new purchase, or at death with no spouse.
//
// Owners at enactment: SCF 2025 owner households (HOUSES > 0) benchmarked to the DFA, collapsed into
// cells (homeowner-credit-cells.json, scripts/measures/homeowner-credit-cells.mjs): head age at Year 0
// in 5-year bands, couple (two adults) or single, home value bin, persona of the household's income
// rank. Each cell carries its households (w), its mean share of SCF owner-occupied home value (th)
// and the household layer's ratio of the land loss net of the existing credit to the gross loss (k).
// A household's Year-1 loss is th x k x the engine's Year-1 owner-occupied land loss over the
// population index, and its bill th x the owner-occupied land tax over the population index, the
// household layer's convention (household-model.js homeLandLoss, household-report.mjs nwParts).
// The balance is a fixed dollar amount set in Year 1 (not indexed) [U].
//
// Each cell is followed as expected values (shares of its households) by head age a = Year-0 age + t:
//   death: CDC 2023 life table qx (age-profile.js AGE_QX), both spouses the head's age [U]; a couple
//     loses one spouse with 2q(1-q) and both with q^2; a single owner dies with q.
//   sale: the AHS 2023 sale rate by age; a seller buys again with the AHS share by age and keeps the
//     credit (the next home's bill is taken equal to the last one's [U]); one who does not buy again
//     enters the cash payout if 65 or over, and otherwise loses the balance (lapse at sale: no
//     purchase within the 3-year window is counted beyond the AHS share [U], and no credit is used
//     while renting, so the lapse 3 years on has the same budget effect as one at sale).
//   cash payout: remaining balances and yearly payouts (60% of the last bill) of a cell's 65+ sellers
//     are pooled (couple and single pools) and paid at the pool's yearly rate until the pool is
//     used [U: pooling lets earlier and later sellers' payouts end together]; it ends at death with
//     no spouse.
// Order within a year: the year's bill is paid (credit first), payouts are made, then deaths and sales.
import { AGE_QX } from '@/lib/age-profile';
import CELLS from '@/lib/macro/homeowner-credit-cells.json';

export const HOMEOWNER_CREDIT = { cap: 50_000, billShare: 0.6, cashAge: 65, lapseYears: 3 };

// AHS 2023 national PUF v1.1: owners' yearly sale rate (householder moved in 2022 from a home the
// household owned, over owner households) and the share of those sellers who own the new home, by
// householder age at the 2023 interview (scripts/measures/owner-mobility.py; data/owner-mobility.json,
// standard errors and sample sizes there) [S/D]. It misses owners who stop being householders
// (joining another household, entering care) [U].
export const OWNER_SALE_BY_AGE = [
  // [first age, sale rate, share buying again]
  [0, 0.06205, 0.5384], [35, 0.04729, 0.7522], [45, 0.03786, 0.6473], [55, 0.03203, 0.7952], [65, 0.02539, 0.7756], [75, 0.02105, 0.7016], [85, 0.02369, 0.2047],
];
const bandOf = a => { let r = OWNER_SALE_BY_AGE[0]; for (const b of OWNER_SALE_BY_AGE) if (a >= b[0]) r = b; return r; };
const qx = a => AGE_QX[Math.min(AGE_QX.length - 1, Math.max(0, Math.round(a)))];

// Cell key shared with the cells script and the household report: Year-0 head age band, couple,
// home value bin (log steps of 0.15), persona.
export const CREDIT_HOME_BIN = 0.15;
export const creditCellKey = (age, adults, houses, k) =>
  `${Math.min(19, Math.floor(Math.min(99, Math.max(18, age)) / 5))}|${adults >= 2 ? 1 : 0}|${Math.floor(Math.log(houses) / CREDIT_HOME_BIN)}|${k}`;
export const CREDIT_CELLS = CELLS;

// Targeted variants (sizing only; the ruled design is 'all'): p.homeownerCreditTarget
//   'all' (default, as ruled): every owner at enactment;
//   'bottom80': owners below the P80 Year-0 wealth line only;
//   'phaseP80P90': the balance falls linearly from full at the P80 Year-0 wealth line to zero at the
//     P90 line;
//   'nwCap': the balance is also capped at p.homeownerCreditNwCapShare (0.25) of the household's
//     Year-0 net worth (none with zero or negative net worth).
// Wealth = SCF 2025 net worth benchmarked to the DFA 2025:Q3, households ranked with BILL and ELON
// (homeowner-credit-cells.mjs); the lines are in CELLS.targeting.wealthLines. A cell whose households
// differ in eligibility is split into sub-cells (CELLS.targeting.split[target][cell index]: [share of
// the cell's households, multiplier, mean Year-0 net worth or null]), each followed on its own, so a
// sub-cell's owners use their balances at their own pace [D: within a sub-cell the multiplier is the
// mean of its households' phase-out factors, and net worth is binned in 5% steps].
export const CREDIT_TARGETS = ['all', 'bottom80', 'phaseP80P90', 'nwCap'];
export const CREDIT_NW_CAP_SHARE = 0.25;
export const creditTargetOf = p => p.homeownerCreditTarget ?? 'all';
// Phase-out factor at Year-0 net worth nw (1 at or below the P80 line, 0 at or above the P90 line).
export const phaseFactor = (nw, lines) => Math.max(0, Math.min(1, (lines.p90 - nw) / (lines.p90 - lines.p80)));
// Sub-cell of a household for a target, from its Year-0 net worth (shared with the cells script and
// the household report): a string that groups households with the same multiplier and net worth bin.
export const NW_BIN = 0.05, NW_CAP_MAX = 400_000;
export function creditSubKey(target, nw, lines) {
  if (target === 'bottom80') return nw < lines.p80 ? 'e' : 'x';
  if (target === 'phaseP80P90') { const f = phaseFactor(nw, lines); return f >= 1 ? 'e' : f <= 0 ? 'x' : `f${Math.floor(f / NW_BIN)}`; }
  if (target === 'nwCap') return nw >= NW_CAP_MAX ? 'e' : nw <= 0 ? 'z' : `n${Math.floor(Math.log(nw) / NW_BIN)}`;
  return 'e';
}
// A household's own balance under a target (nominal Year-1 $): loss up to the cap, times the
// multiplier, and under 'nwCap' at most the share of Year-0 net worth.
export function householdGrant(p, target, loss, nw, lines, cap) {
  const m = Math.max(0, Math.min(cap, loss));
  if (target === 'bottom80') return nw < lines.p80 ? m : 0;
  if (target === 'phaseP80P90') return m * phaseFactor(nw, lines);
  if (target === 'nwCap') return Math.min(m, (p.homeownerCreditNwCapShare ?? CREDIT_NW_CAP_SHARE) * Math.max(0, nw));
  return m;
}

// lossPerTheta: Year-1 owner-occupied land loss over the population index (nominal $); cap in
// Year-1 dollars.
export function creditInit(p, lossPerTheta) {
  const cap = p.homeownerCreditCap ?? HOMEOWNER_CREDIT.cap, target = creditTargetOf(p);
  if (!CREDIT_TARGETS.includes(target)) throw new Error(`homeownerCreditTarget ${target}: one of ${CREDIT_TARGETS.join(', ')}`);
  const nwShare = p.homeownerCreditNwCapShare ?? CREDIT_NW_CAP_SHARE;
  const split = target === 'all' ? null : CELLS.targeting.split[target];
  const cells = [];
  CELLS.cells.forEach(([key, a0, couple, w, th, k], ci) => {
    const m = Math.max(0, Math.min(cap, th * k * lossPerTheta));
    const subs = split?.[ci] ?? [[1, 1, null, 'e']];
    for (const [ws, mult, nw, sub] of subs) {
      const b0 = mult * (nw == null ? m : Math.min(m, nwShare * Math.max(0, nw)));
      cells.push({ key: split ? `${key}#${sub}` : key, cell: ci, a0, couple, w: w * ws, th, k, persona: key.split('|')[3], b0, b: b0, mC: couple, mS: 1 - couple, RC: 0, QC: 0, RS: 0, QS: 0 });
    }
  });
  const granted = cells.reduce((t, c) => t + c.w * c.b0, 0);
  return { p, cap, target, lossPerTheta, cells, granted, households: cells.reduce((t, c) => t + c.w, 0), hist: [], bills: [], paid: [],
    cum: { onBills: 0, cash: 0, lapsedSale: 0, lapsedDeath: 0 } };
}

// One cell, one year at head age a with the cell's bill (nominal $ per Year-0 household that owns):
// the bill is paid (credit first), payouts are made, then deaths and sales. Mutates the cell; returns
// the year's pieces per Year-0 household of the cell (creditYear sums them in the original order).
function stepCell(c, a, bill, share, cashAge) {
  const own = c.mC + c.mS;
  const use = c.b > 0 ? Math.min(c.b, share * bill) : 0;
  c.b -= use;
  const payC = c.RC > 0 ? Math.min(c.RC, c.QC) : 0, payS = c.RS > 0 ? Math.min(c.RS, c.QS) : 0;
  c.RC -= payC; c.RS -= payS;
  if (c.RC <= 1e-9 * c.b0) { c.RC = 0; c.QC = 0; }
  if (c.RS <= 1e-9 * c.b0) { c.RS = 0; c.QS = 0; }
  // Deaths (end of year).
  const q = qx(a), both = q * q, one = 2 * q * (1 - q);
  const died = (c.mC * both + c.mS * q) * c.b + c.RC * both + c.RS * q;
  const mC = c.mC * (1 - q) * (1 - q), mS = c.mS * (1 - q) + c.mC * one;
  const RC = c.RC * (1 - q) * (1 - q), QC = c.QC * (1 - q) * (1 - q);
  const RS = c.RS * (1 - q) + c.RC * one, QS = c.QS * (1 - q) + c.QC * one;
  // Sales among survivors.
  const [, sale, again] = bandOf(a), leave = sale * (1 - again);
  let lapsedMass = 0, lapsedB = 0;
  if (a >= cashAge) {
    c.RC = RC + mC * leave * c.b; c.QC = QC + mC * leave * share * bill;
    c.RS = RS + mS * leave * c.b; c.QS = QS + mS * leave * share * bill;
  } else {
    lapsedMass = (mC + mS) * leave; lapsedB = c.b;
    c.RC = RC; c.QC = QC; c.RS = RS; c.QS = QS;
  }
  c.mC = mC * (1 - leave); c.mS = mS * (1 - leave);
  return { own, use, payC, payS, died, mSurv: mC + mS, leave, lapsedB, lapsed: a < cashAge };
}

// One year: billPerTheta is the owner-occupied land tax over the population index (nominal $).
// Returns the year's credit on bills, cash payouts, lapses and the outstanding balance (nominal $),
// with the credit on bills plus payouts by persona.
export function creditYear(S, yr, billPerTheta) {
  // A path that has turned non-finite (past its crossing in a shock draw): the state stops at the
  // last finite year, so the balances can still be valued from there; the year's flows are NaN, as
  // the land tax they come off is.
  if (!Number.isFinite(billPerTheta)) {
    S.bills[yr] = NaN; S.paid[yr] = NaN;
    return { onBills: NaN, cash: NaN, lapsedSale: NaN, lapsedDeath: NaN, balance: NaN, holders: NaN, byPersona: Object.fromEntries(S.cells.map(c => [c.persona, NaN])) };
  }
  const share = S.p.homeownerCreditShare ?? HOMEOWNER_CREDIT.billShare, cashAge = S.p.homeownerCreditCashAge ?? HOMEOWNER_CREDIT.cashAge;
  let onBills = 0, cash = 0, lapsedSale = 0, lapsedDeath = 0, balance = 0, holders = 0;
  const byPersona = {}, paid = S.keepHistory ? new Float64Array(S.cells.length) : null;
  S.cells.forEach((c, i) => {
    const f = stepCell(c, c.a0 + yr, c.th * billPerTheta, share, cashAge);
    const usedHere = c.w * (f.own * f.use + f.payC + f.payS);
    onBills += c.w * f.own * f.use; cash += c.w * (f.payC + f.payS);
    byPersona[c.persona] = (byPersona[c.persona] ?? 0) + usedHere;
    lapsedDeath += c.w * f.died;
    if (f.lapsed) lapsedSale += c.w * f.mSurv * f.leave * f.lapsedB;
    balance += c.w * ((c.mC + c.mS) * c.b + c.RC + c.RS);
    holders += c.w * (c.mC + c.mS);
    if (paid) paid[i] = f.own * f.use + f.payC + f.payS;
  });
  S.cum.onBills += onBills; S.cum.cash += cash; S.cum.lapsedSale += lapsedSale; S.cum.lapsedDeath += lapsedDeath;
  S.bills[yr] = billPerTheta; S.paid[yr] = onBills + cash; S.lastYear = yr;
  if (paid) S.hist[yr] = { billPerTheta, paid };
  return { onBills, cash, lapsedSale, lapsedDeath, balance, holders, byPersona };
}

// Discount rates for t = 1..T with any non-finite year (a path past its crossing) held at the last
// finite rate.
const finiteRates = (rates, T) => { const out = []; let last = 0; for (let t = 1; t <= T; t++) { if (Number.isFinite(rates[t])) last = rates[t]; out[t] = last; } return out; };

// Present value at the end of the last finite year T of each cell's remaining credit per Year-0
// household (nominal $): its holders and payout pools followed on, with deaths, sales and lapses as in
// creditYear, bills growing at their last year's rate and discounted at the last year's rate. Works on
// copies; the state is not changed.
function creditTail(S, rateT) {
  const share = S.p.homeownerCreditShare ?? HOMEOWNER_CREDIT.billShare, cashAge = S.p.homeownerCreditCashAge ?? HOMEOWNER_CREDIT.cashAge;
  const T = S.lastYear, g = S.bills[T - 1] > 0 ? S.bills[T] / S.bills[T - 1] : 1;
  return S.cells.map(c0 => {
    if (!(c0.b > 1e-9 * c0.b0 || c0.RC > 0 || c0.RS > 0)) return 0;
    const c = { ...c0 };
    let pv = 0, disc = 1;
    for (let s = T + 1; s <= T + 150 && (c.b > 1e-9 * c.b0 || c.RC > 0 || c.RS > 0) && c.mC + c.mS + c.RC + c.RS > 0; s++) {
      disc /= 1 + rateT;
      const f = stepCell(c, c.a0 + s, c.th * S.bills[T] * Math.pow(g, s - T), share, cashAge);
      pv += disc * (f.own * f.use + f.payC + f.payS);
    }
    return pv;
  });
}

// Present value at the end of each year t = 1..T of each cell's remaining credit per Year-0 household
// (nominal $; needs S.keepHistory): the cell's later payments (credit on bills and cash to 65+
// sellers), discounted at the Treasury rate. The cell's later years in the run are its expected
// path from the end of year t, so the value already takes off the chance of a lapse at a sale without
// a purchase or at a death without a spouse, and counts the cash paid to sellers 65 and over (card 1
// lapses; 2026-12-09). Years after the run: creditTail. rates[t] for t = 1..T (nominal). Returns
// values[t][cell index].
export function creditValues(S, rates) {
  const T = S.lastYear, R = finiteRates(rates, T), out = [];
  out[T] = creditTail(S, R[T]);
  for (let t = T - 1; t >= 1; t--) {
    const next = out[t + 1], paid = S.hist[t + 1].paid, d = 1 + R[t + 1];
    out[t] = next.map((v, i) => paid[i] === 0 && v === 0 ? 0 : (paid[i] + v) / d);
  }
  return out;
}

// Present value of all outstanding credit at the end of each year t = 0..T (nominal $; t = 0 is
// enactment): the government's liability, the sum over cells of creditValues weighted by households,
// from the yearly totals (no history needed). rates[t] for t = 1..T (a path's own market Treasury
// rate); T is the state's last finite year.
export function creditLiability(S, rates) {
  const T = S.lastYear, R = finiteRates(rates, T), out = [];
  const tail = creditTail(S, R[T]);
  out[T] = S.cells.reduce((t, c, i) => t + c.w * tail[i], 0);
  for (let t = T - 1; t >= 0; t--) out[t] = S.paid[t + 1] === 0 && out[t + 1] === 0 ? 0 : (S.paid[t + 1] + out[t + 1]) / (1 + R[t + 1]);
  return out;
}
