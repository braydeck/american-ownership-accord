// Top-end scoring alternatives and the Accord provisions ruled 2026-12-09 (interest charge on put-off
// tax, borrowing tax, exit tax, 21-year trust realization, end of like-kind exchange deferral). All are
// switches or parameters whose defaults leave the engine unchanged. Inputs extracted by
// scripts/measures/top-end-sources.py into scripts/measures/data/top-end-sources.json:
//   IRS SOI Table 1.4, tax years 2022 and 2023 (net capital gain by size of AGI) [S].
//   U.S. Treasury, Tax Expenditures FY2027 (December 16, 2025), Table 1 and the individual table,
//     lines 75 (step-up at death), 76 (carryover basis on gifts), 78 (like-kind exchanges) [S].
//   Federal Reserve SCF 2025 summary extract: household debt and unrealized gains [S].
// Tags: [S] sourced, [D] derived, [U] unsourced.
import { CBO_GDP_FY2026, cboEcon } from '@/lib/cbo-baseline';
import { STATE_TOP_RATE, SS_RATE } from '@/lib/income-tax';

// ── Defaults ───────────────────────────────────────────────────────────────────────────────────
// BASE_PARAMS leaves these null; a null takes the core default with the macro core on (Brayden's
// rulings of 2026-12-09: the Treasury step-up base with gifts, SOI 2022 gains shares, the interest
// charge with the tax-motivated postponed share shrunk fully, the borrowing tax, §1031 repeal, the
// exit tax and the 21-year trust rule; the last two have no sourced base and score zero) and the
// earlier behavior with the core off, which the live site's engine keeps. Interest accrues from
// enactment only (deathInterestFactor), as built. An explicit value overrides either.
export const TOP_END_CORE_DEFAULTS = { cgShareSource: 'soi2022', realizationBase: 'treasuryStepUpGifts', interestChargeOn: true,
  interestChargePostponedShrink: 1, borrowingTaxOn: true, exitTaxOn: true, trustDeemedRealizationOn: true, likeKindEndOn: true };
export const TOP_END_OFF_DEFAULTS = { cgShareSource: 'model', realizationBase: 'pwbm', interestChargeOn: false,
  interestChargePostponedShrink: 0, borrowingTaxOn: false, exitTaxOn: false, trustDeemedRealizationOn: false, likeKindEndOn: false };
export function withTopEndDefaults(p) {
  const keys = Object.keys(TOP_END_CORE_DEFAULTS);
  if (keys.every(k => p[k] != null)) return p;
  const d = p.macroCoreOn ? TOP_END_CORE_DEFAULTS : TOP_END_OFF_DEFAULTS;
  return { ...p, ...Object.fromEntries(keys.map(k => [k, p[k] ?? d[k]])) };
}

// ── Gains share of AGI by BRACKETS row ──────────────────────────────────────────────────────────
// Net capital gain (capital gain distributions + Schedule D taxable net gain - net loss) over AGI,
// IRS SOI Table 1.4, SOI classes mapped to BRACKETS rows as WAGE_SHARE (income-tax.js); the $0-10K
// row leaves out returns with no AGI [S/D]. Tax year 2023's $0-10K share is negative (-0.0026),
// held at 0 [D]. brackets.js cgShare (unsourced) stays the default.
export const SOI_NET_GAIN_SHARE = {
  soi2022: [0.0071, 0.0065, 0.0059, 0.0059, 0.0041, 0.0078, 0.0099, 0.0186, 0.0186, 0.0513, 0.1083, 0.1637, 0.2333, 0.3028, 0.4764],
  soi2023: [0, 0.0038, 0.005, 0.0035, 0.0041, 0.0049, 0.0075, 0.0149, 0.0149, 0.0378, 0.0809, 0.1296, 0.1809, 0.2414, 0.3947],
};
// p.cgShareSource: 'model' (brackets.js) | 'soi2022' | 'soi2023'. Applies to the income tax's gains
// split (realization cycle factor) and the gains part of the top response; other uses of cgShare
// (worker-equity.js, household-model.js current-law preference share, converted wages) are unchanged.
export const cgSharesFor = p => SOI_NET_GAIN_SHARE[withTopEndDefaults(p).cgShareSource] ?? null;

// ── Combined top rates ─────────────────────────────────────────────────────────────────────────
// Current law's top rate on gains, 20% + 3.8% NIIT [S]. The Accord's: top income rate plus the 12.4%
// contribution and any health contribution, as the engine's realization rescale uses.
export const CL_TOP_GAINS_RATE = 0.238;
export const accordTopGainsRate = p => p.incomeTaxHigh + SS_RATE + (p.healthSupplementOn ? p.healthContributionRate : 0);
// The engine's top response (income-tax.js), applied to a gains base: ((1 - t1 - state) / (1 - t0 -
// state))^etiTop, with t0 the current-law gains rate including the NIIT.
export const gainsResponse = p => Math.pow((1 - accordTopGainsRate(p) - STATE_TOP_RATE) / (1 - CL_TOP_GAINS_RATE - STATE_TOP_RATE), p.incomeTaxEtiTop);

// ── Treasury tax expenditures as a share of GDP ────────────────────────────────────────────────
// FY2026-35 total over CBO's nominal GDP for FY2026-35 (FY2026 level, grown by CBO's real growth and
// GDP price inflation, cbo-baseline.js) [D], the ten-year averaging the Penn Wharton figure uses.
const CBO_GDP_FY2026_35 = (() => { let g = CBO_GDP_FY2026, t = g; for (let fy = 2027; fy <= 2035; fy++) { const e = cboEcon(fy); g *= (1 + e.realGrowth) * (1 + e.inflation); t += g; } return t; })();
export const TE_STEP_UP_GDP = 569.43e9 / CBO_GDP_FY2026_35;       // line 75, individual = total [S/D]
export const TE_GIFT_CARRYOVER_GDP = 62.49e9 / CBO_GDP_FY2026_35; // line 76 [S/D]
export const TE_LIKE_KIND_GDP = 103.86e9 / CBO_GDP_FY2026_35;     // line 78, individual ($106.08B total less $2.22B corporate) [S/D]
// A tax expenditure at current-law gains rates, rescaled to the Accord's top rate on gains with the
// engine's top response [D]. Treasury's estimates are static and use each taxpayer's own rate, many
// below 23.8%, so dividing by 23.8% leans low.
const rescaled = (teGdp, p) => teGdp * accordTopGainsRate(p) / CL_TOP_GAINS_RATE * gainsResponse(p);

// ── Tax at death and on gifts (Canonical 4.4) ──────────────────────────────────────────────────
// p.realizationBase:
//   'pwbm' (default): Penn Wharton (2021) scores repealing step-up at +$146B over FY2022-31 at a 39.6%
//     rate (~0.052% of GDP), scaled linearly to the Accord's top rate on gains (no response).
//   'treasuryStepUp': Treasury's step-up tax expenditure (line 75), rescaled with the top response.
//   'treasuryStepUpGifts': the same plus carryover basis on gifts (line 76).
const REALIZATION_GDP_AT_396 = 0.00052;
export function realizationGdpFor(p) {
  p = withTopEndDefaults(p);
  if (p.realizationBase === 'treasuryStepUp') return rescaled(TE_STEP_UP_GDP, p);
  if (p.realizationBase === 'treasuryStepUpGifts') return rescaled(TE_STEP_UP_GDP + TE_GIFT_CARRYOVER_GDP, p);
  return REALIZATION_GDP_AT_396 * accordTopGainsRate(p) / 0.396;
}

// ── (a) Interest charge on put-off tax (Auerbach 1991, AER 81(1), retrospective taxation) ──────
// Tax due at sale or death carries interest at the Treasury rate for the years it was put off, so
// waiting no longer lowers the tax. Postponed-income balance (engine): the tax owed on the balance
// is carried as its own stock, raised each year by the tax on the year's growth and by interest on
// the tax already owed; a realized share pays the same share of that stock. With a zero rate the stock
// equals the rate times the balance, the engine's tax without the charge [D].
// Tax at death: gains held to death under current law accrued over years before death; the charge
// runs only from enactment (a charge for years before the rule existed would be retroactive), on the
// part of the holding period after enactment. p.interestChargeDeathHoldYears is the average holding
// period of gains taxed at death; no source found, so it defaults to null and that part is unscored.
// p.interestChargePostponedShrink: share of the postponed flow that is instead realized in the year it
// arises, because waiting no longer pays (the theory's direction; size not sourced, default 0).
export function deathInterestFactor(p, yr, rate) {
  const H = p.interestChargeDeathHoldYears;
  if (!p.interestChargeOn || !(H > 0)) return 1;
  // Gains accrue evenly over the H years before death; accrual τ years before death carries
  // (1 + rate)^τ - 1 of interest if it came after enactment (τ < yr).
  let s = 0;
  for (let tau = 0; tau < Math.min(H, yr); tau++) s += Math.pow(1 + rate, tau + 0.5) - 1;
  return 1 + s / H;
}

// ── (b) Borrowing tax ──────────────────────────────────────────────────────────────────────────
// All of a person's borrowing is added up, whatever the collateral; the amount above $5M counts as a
// sale of unrealized gains up to the size of the loan, and the basis rises by the gain taxed. Base:
// SCF 2025, household debt above $5M per person (married and partnered households split over two
// adults), capped at the household's unrealized gains: $21.6B (9,780 households; $106.4B and 33,666
// households if the line were per household) [S/D], over FY2025 GDP. Taxed once in Year 1, then on
// growth of the excess with nominal GDP [U]. Omits the Forbes 400 (outside the SCF) and most of Z.1
// security credit to households ($609B at end-2025: $174B margin accounts at brokers, $435B margin
// loans from banks; the sector includes nonprofits and hedge funds) [S]. No borrowing response and no
// offset against the tax at death the same gains would later pay, so the stock part leans high on
// timing and the base leans low on coverage.
export const BORROWING_ABOVE_LINE_GDP = 21.6e9 / 30.36e12;
export function borrowingTaxYear(p, yr, nominalGdp, nomGrowth) {
  if (!p.borrowingTaxOn) return 0;
  const base = yr === 1 ? BORROWING_ABOVE_LINE_GDP * nominalGdp : BORROWING_ABOVE_LINE_GDP * nominalGdp * nomGrowth / (1 + nomGrowth);
  return base * accordTopGainsRate(p);
}

// ── (c) Exit tax at Accord rates (IRC §877A) ───────────────────────────────────────────────────
// Unrealized gains of covered expatriates are taxed as if sold the day before expatriation. No source
// found for the gains expatriates hold (IRS publishes names, not amounts), so p.exitTaxGainsGdp (gains
// marked to market a year, share of GDP) defaults to 0: built, unscored.
export const exitTaxYear = (p, nominalGdp) => p.exitTaxOn ? (p.exitTaxGainsGdp ?? 0) * nominalGdp * accordTopGainsRate(p) : 0;

// ── (d) Trusts realize their gains every 21 years (Canada's deemed disposition) ────────────────
// A trust's assets are treated as sold on each 21st anniversary; anniversaries spread evenly, so 1/21
// of trust unrealized gains a year. SCF 2025 households report $5.69T in trusts and managed accounts
// (TRUSTS; top 0.1% by net worth $1.26T) [S] but not their unrealized gains, so
// p.trustUnrealizedGainsGdp defaults to 0: built, unscored.
export const trustRealizationYear = (p, nominalGdp) => p.trustDeemedRealizationOn ? (p.trustUnrealizedGainsGdp ?? 0) / 21 * nominalGdp * accordTopGainsRate(p) : 0;

// ── (e) End of like-kind exchange deferral (§1031) ─────────────────────────────────────────────
// Treasury's individual tax expenditure (line 78), rescaled with the top response [S/D]. Treasury
// measures deferrals on a cash basis; under the Accord's realization at death the deferred gains
// would be taxed later anyway, so this is partly timing and overlaps 'treasuryStepUp'.
export const likeKindYear = (p, nominalGdp) => p.likeKindEndOn ? rescaled(TE_LIKE_KIND_GDP, p) * nominalGdp : 0;
