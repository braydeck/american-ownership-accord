# Health workforce wage channel: evidence notes (red team, 2026-11-30)

Runs `scripts/redteam-health-workforce.mjs` and writes `redteam-health-workforce.json`. Working tree engine, `BASE_PARAMS`, normal growth. Baseline Year-35 debt in this tree is 96.4% of GDP. Tags: [S] read in the cited source, [D] arithmetic on sourced figures, [U] unsourced.

## 1. Immigrant nurses: wages and native supply

- **Cortés and Pan (2014), Boston Fed WP 14-7; published in J. Health Econ. 37:164-180.** Foreign-born nurses rose from 9% of RNs in 1980 to 14% in 2010 (p. 5) [S]. Over 10 years, 1.6 to 2 fewer native RNs work in a city for each foreign-born RN who arrives, using cross-city 2SLS (p. 10, Table 3) [S]. Within cities, using experience cells, the figure is about 0.9 (p. 3) [S]. Fewer natives sit the NCLEX licensing exam (p. 3) [S]. The authors find "little evidence of declining wages" (p. 4). In Table 7 (p. 37), the 2SLS effects on native RN wages are positive or zero and insignificant once controls are added [S]. Their explanation is monopsony and wage rigidity: hospital-level labor supply elasticity is about 0.1 (Staiger, Spetz and Phibbs, cited on p. 20) [S].
- **Chung and Arends-Kuenning (2020), IZA J. Labor Policy 10:14, p. 3.** Using foreign-educated nurses instead of foreign-born nurses, they find no displacement in the short or long run. Single-instrument IV shows 1 to 2 additional native nurses per foreign-educated nurse, and the effect of lagged inflows on native wages is positive and significant [S]. The paper attributes the gap with Cortés-Pan mainly to the definition used.
- **Schumacher (2011), Health Econ. 20(3):362-378, abstract.** Foreign-trained nurses "slightly reduce" native RN earnings. Non-citizen foreign-born RNs earn 4.5% less, and the gap closes after about 6 years in the US [S].
- **Netted.** No US study finds RN wages falling when immigrant nurses arrive. On crowd-out the literature splits: Cortés-Pan find displacement of 1 or more natives per arrival (enough to cancel the supply gain), while Chung and Arends-Kuenning find none. The central case uses 0.5. The low case uses 1.0, and the high case uses 0.

## 2. Aides, nursing homes and home care

- **Immigrant shares.** Immigrants are 30% of direct care workers (aides and nursing assistants; KFF, July 9 2026, 2024 ACS) [S]. The share is 33% in home care and 25% in nursing facilities [S]. In nursing homes they are about 19% of CNAs, 16% of LPNs and 20% of RNs (Grabowski, Gruber and McGarry, Sec. II.B) [S].
- **Grabowski, Gruber and McGarry, AJHE 12(3), 2026 (NBER w30960).** A 10% rise in female immigrants raises nursing home direct-care hours per resident day by 0.8%, CNA hours by 0.7% and RN hours by 1.2% (Sec. IV.C) [S]. They find no crowd-out of more skilled staff [S]. Effects on CNA, LPN and RN wages are negligible, about -0.01% to -0.03% per 1,000 female immigrants (Table 6) [S]. The authors read this as "excess demand for staff". Adverse events among residents fall (Table 7) [S].
- **Furtado and Ortega (JHR 61(1), 2026; WP April 2023 cited).** For each 1,000 immigrants arriving in a commuting zone, nursing employment rises by 163, of whom 128 are aides. Of the 163, 58 are natives, so natives are crowded into aide jobs (p. 36, Tables 7-8) [S]. There is no native crowd-in for RNs (pp. 36-37) [S]. Immigrants are 17.5% of nursing assistants, 12.6% of RNs and 9.2% of LPNs (p. 33) [S].
- **Cortés (2008), JPE 116(3):381-422, abstract.** A 10% rise in the low-skilled immigrant share of the labor force lowers prices of immigrant-intensive services (housekeeping, gardening) by 2%, and lower wages are the mechanism [S]. Home care is not among the services measured, so applying the result to home care prices is an inference.
- **Netted.** Immigration raises aide staffing and nursing home quality with near-zero wage effects, and native supply is crowded in. The quality gain is real but is not a fiscal saving in the engine.

## 3. Labor share and wage growth

- **Hospitals.** Compensation is 51.1% of costs in the 2023-based IPPS market basket: wages 40.6% and benefits 10.5% after contract labor is allocated. The labor-related share is 66.0%. Both weights are proxied by the ECI for hospital workers (FY2026 IPPS final rule, 90 FR 36862, Tables IV-01/IV-02) [S].
- **Occupations in the model** (BLS Employment Projections Table 1.2, 2025 employment and median wage) [S]: RNs 3.47M at $97,550, LPNs 0.67M at $64,400, nursing assistants 1.51M at $42,260, and home health and personal care aides 4.68M at $35,800. Together they are 10.3M, 6.1% of 170.3M jobs. Their compensation (wages x 1.26 benefit load) is 13.9% of national health spending: RNs 7.7%, aides 3.8%, NAs 1.4%, LPNs 1.0% [D]. A 1% cut in all four wages lowers health prices by 0.14%.
- **Wage growth.** Hospital wages grew about as fast as all wages. The ECI wages index (Dec 2005 = 100) reached 177.1 for hospitals against 173.7 for all civilian workers at Q4 2025, a 0.1 pp a year gap (FRED CIU1026220000000I, CIU1020000000000I) [S]. Excess cost growth is mostly volume and non-wage prices, not health wages per worker.
- **Projections.** BLS projects aides +18.1% and RNs +5.6% in 2025-35, against +3.5% for all jobs (Table 1.2) [S].

## 4. Pass-through to engine spending

Medicare's hospital rates update by the market basket, so a lower hospital ECI lowers Medicare rates with about a year's lag (90 FR 36862). The Fund pays 150% of Medicare, so its rates follow in the same proportion. The model applies a price multiplier (1 - dp) with a one-year lag to Health Fund spending, added residents' health and Medicare costs, baseline Medicare outlays, and, in the same proportion, the cap, payment-level and administrative savings and the state clawback. Lost tax on lower health wages is netted at 25% of compensation [U]. Medicaid home and community-based rates have no market basket, so full pass-through to home care is an assumption [U].

## 5. Scale

- **Selection evidence.** In Australia's 2023-24 Skill stream, registered nurses were the top nominated occupation: 28.4% of Skilled Independent, 16.2% of Employer Sponsored and 12.0% of State/Territory Nominated primary applicants. That is at least 9,659 of 66,219 skill primary applicants (14.6%) (Home Affairs, Migration Trends 2023-24, pp. 8-12) [S]. Canada shows a practice gap: 69% of foreign-educated nurses work in health care against 87% of Canadian-educated nurses (`redteam-arrival-litreview.md`).
- **Health share of employed arrivals, h.** The four occupations: low 10%, central 15% (Australia's RN-only floor), high 25%. The high case reads ruling 3.12 (half of arrivals are trades and health workers selected abroad) as half health.
- **Break-even.** At average use, arrivals' own care needs absorb h = 5.9% at Year 1, rising to 11.9% by Year 35 as arrivals age (no deaths in the engine) and health's share of GDP grows. Proportional selection therefore adds nothing net.
- **Workers added, central.** Year 1: 275,000 (RNs 165,000, or 4.8% of today's RNs). Year 10: 2.96M gross. After crowd-out and arrivals' own demand, net RN supply is +9.8% and aides are +2.3%.

## 6. Results (Year-35 debt, % of GDP; baseline 96.4)

| Case | Health price, Yr 10 / Yr 35 | Federal saving Yr 10 (gross / tax offset) | Debt Yr 35 |
| --- | --- | --- | --- |
| Zero (direct wage evidence) | 0 / 0 | 0 | 96.4 (0) |
| Low (full RN crowd-out) | +0.15% / +1.1% | -$10B / -$3B | 96.8 (+0.4) |
| Central | -0.16% / +0.14% | $12B / $4B | 96.2 (-0.2) |
| Central, no RN crowd-out | -0.45% / -0.68% | $34B / $10B | 94.9 (-1.5) |
| Central, Borjas 0.35 | -0.28% / +0.25% | $22B / $7B | 96.0 (-0.4) |
| High | -1.6% / -3.2% | $116B / $35B | 90.5 (-5.9) |

Inverse elasticity (% wage change per 1% net supply): 0 for the zero case, because all four direct health studies find none. The low case uses 0.1. The central case uses 0.2, between the health-sector estimates (about 0) and Borjas (2003) for national skill groups ("a 10 percent increase in supply reduces wages by 3 to 4 percent", NBER w9755 abstract). The high case uses 0.4. The wage response uses log supply. The high case's Year-35 RN supply is +109%, far outside any estimated range.

## 7. Where it belongs in health.js

Add `healthWageFactor(yr, p)` next to `healthCapFactor`. In `healthFiscalYear`, multiply `fundSpend`, `perEnrollee`, `nheCapped`, `clawback` and `medicareSavings` by it. Subtract a baseline Medicare term, `medicareGdp(fy) * trendNomGdp * capped * (1 - factor)`, from `netOutlays`. Apply the same factor to `nheShareOfGdp`'s Accord path and to `IMMIGRANT_COSTS.medicare` in `fiscal-engine.js`. The factor needs arrivals by occupation, which the engine does not carry. The lost wage tax belongs on the revenue side.

## 8. Not verified

- HRSA RN shortage (10% in 2027 to 6% in 2037) and LPN adequacy of 64% in 2037: secondary reports only, because the HRSA PDF returned 403. A shortage would absorb some added supply with no wage effect.
- NBER w34791 (Grabowski et al. 2026): "1,000 immigrants -> 142 foreign health workers, no crowd-out", seen only in a search snippet.
- MPI's 16% foreign-born RN share and 40% for home health aides (2021): snippet only.
- Canada Express Entry health share of invitations (about 12% in 2024): third-party tally only.
- Furtado and Ortega's result that quality gains occur only in competitive markets: UConn press coverage only.
- SNF and home health market basket compensation weights: not opened.
- The 25% tax offset, the occupation mix of health arrivals, and LTC demand scaling with overall per-capita use: all [U]. The last overstates aide demand from arrivals aged 65-75.
