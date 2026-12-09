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

// lossPerTheta: Year-1 owner-occupied land loss over the population index (nominal $); cap in
// Year-1 dollars.
export function creditInit(p, lossPerTheta) {
  const cap = p.homeownerCreditCap ?? HOMEOWNER_CREDIT.cap;
  const cells = CELLS.cells.map(([key, a0, couple, w, th, k]) => {
    const b0 = Math.max(0, Math.min(cap, th * k * lossPerTheta));
    return { key, a0, couple, w, th, k, persona: key.split('|')[3], b0, b: b0, mC: couple, mS: 1 - couple, RC: 0, QC: 0, RS: 0, QS: 0 };
  });
  const granted = cells.reduce((t, c) => t + c.w * c.b0, 0);
  return { p, cap, lossPerTheta, cells, granted, households: cells.reduce((t, c) => t + c.w, 0), hist: [],
    cum: { onBills: 0, cash: 0, lapsedSale: 0, lapsedDeath: 0 } };
}

// One year: billPerTheta is the owner-occupied land tax over the population index (nominal $).
// Returns the year's credit on bills, cash payouts, lapses and the outstanding balance (nominal $),
// with the credit on bills plus payouts by persona.
export function creditYear(S, yr, billPerTheta) {
  const share = S.p.homeownerCreditShare ?? HOMEOWNER_CREDIT.billShare, cashAge = S.p.homeownerCreditCashAge ?? HOMEOWNER_CREDIT.cashAge;
  let onBills = 0, cash = 0, lapsedSale = 0, lapsedDeath = 0, balance = 0, holders = 0;
  const byPersona = {}, rec = [];
  for (const c of S.cells) {
    const a = c.a0 + yr, bill = c.th * billPerTheta, own = c.mC + c.mS;
    const use = Math.min(c.b, share * bill);
    c.b -= use;
    const payC = Math.min(c.RC, c.QC), payS = Math.min(c.RS, c.QS);
    c.RC -= payC; c.RS -= payS;
    if (c.RC <= 1e-9 * c.b0) { c.RC = 0; c.QC = 0; }
    if (c.RS <= 1e-9 * c.b0) { c.RS = 0; c.QS = 0; }
    const usedHere = c.w * (own * use + payC + payS);
    onBills += c.w * own * use; cash += c.w * (payC + payS);
    byPersona[c.persona] = (byPersona[c.persona] ?? 0) + usedHere;
    // Deaths (end of year).
    const q = qx(a), both = q * q, one = 2 * q * (1 - q);
    lapsedDeath += c.w * ((c.mC * both + c.mS * q) * c.b + c.RC * both + c.RS * q);
    const mC = c.mC * (1 - q) * (1 - q), mS = c.mS * (1 - q) + c.mC * one;
    const RC = c.RC * (1 - q) * (1 - q), QC = c.QC * (1 - q) * (1 - q);
    const RS = c.RS * (1 - q) + c.RC * one, QS = c.QS * (1 - q) + c.QC * one;
    // Sales among survivors.
    const [, sale, again] = bandOf(a), leave = sale * (1 - again);
    if (a >= cashAge) {
      c.RC = RC + mC * leave * c.b; c.QC = QC + mC * leave * share * bill;
      c.RS = RS + mS * leave * c.b; c.QS = QS + mS * leave * share * bill;
    } else {
      lapsedSale += c.w * (mC + mS) * leave * c.b;
      c.RC = RC; c.QC = QC; c.RS = RS; c.QS = QS;
    }
    c.mC = mC * (1 - leave); c.mS = mS * (1 - leave);
    balance += c.w * ((c.mC + c.mS) * c.b + c.RC + c.RS);
    holders += c.w * (c.mC + c.mS);
    if (S.keepHistory) rec.push([c.mC + c.mS, c.b, c.RC + c.RS, c.QC + c.QS]);
  }
  S.cum.onBills += onBills; S.cum.cash += cash; S.cum.lapsedSale += lapsedSale; S.cum.lapsedDeath += lapsedDeath;
  if (S.keepHistory) S.hist[yr] = { billPerTheta, cells: rec };
  return { onBills, cash, lapsedSale, lapsedDeath, balance, holders, byPersona };
}

// Present value at the end of year t of each cell's unused credit per Year-0 household (nominal $):
// the holders' balance at its use schedule (60% of each later year's bill) and the payout pools at
// their yearly rate, discounted at the Treasury rate. bills[t], rates[t] for t = 1..T (nominal $ per
// unit th, nominal rate); later years extend the last bill growth and rate. Holders' chance of a
// later lapse is not taken off [U]. Returns values[t][cell index].
export function creditValues(S, bills, rates, T) {
  const share = S.p.homeownerCreditShare ?? HOMEOWNER_CREDIT.billShare;
  const g = bills[T] / bills[T - 1], H = T + 120;
  const bill = t => t <= T ? bills[t] : bills[T] * Math.pow(g, t - T), rate = t => rates[Math.min(t, T)];
  const out = [];
  for (let t = 1; t <= T; t++) {
    out[t] = S.cells.map((c, i) => {
      const [own, b, R, Q] = S.hist[t].cells[i];
      let pv = 0, rem = b, remR = R, disc = 1;
      for (let s = t + 1; s <= H && (rem > 0 || remR > 0); s++) {
        disc /= 1 + rate(s);
        const use = Math.min(rem, share * c.th * bill(s)), pay = Math.min(remR, Q);
        rem -= use; remR -= pay;
        pv += disc * (own * use + pay);
      }
      return pv;
    });
  }
  return out;
}
