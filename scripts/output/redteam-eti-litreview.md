# Top-earner elasticity of taxable income: literature review

Red-team input review, 2026-11-30. Parameter: `INCOME_TAX_DEFAULTS.etiTop` (0.15) and the factor line in `bracketIncomeTax` (`src/lib/income-tax.js:208`). Builds on FINDINGS 3.9 and does not repeat its Laffer and retention-shelter arithmetic. Engine runs: `scripts/redteam-eti-review.mjs`, output `scripts/output/redteam-eti-review.json`.

Page references are journal pages where the journal version was read, otherwise printed working-paper pages ("WP p."). "Broad income" means income before deductions; "taxable income" means after deductions. The ETI is the percent change in reported income per 1% change in the net-of-tax rate (1 minus the marginal rate).

## Size of the Accord's rate change

The engine compares a top marginal rate of 82.4% (61.12% income tax, 12.4% Social Security, 8.88% health) with 37% today. The net-of-tax rate falls from 0.63 to 0.176, a log change of −1.27. With Medicare (3.8%) and the average state top rate (5.86%) on both sides, it falls from 0.533 to 0.079, a log change of −1.91.

For comparison, TRA86 raised the top net-of-tax rate from 0.50 to 0.72 (log +0.36), and the 2013 increase moved it by about 0.1 log points. Only three historical episodes are comparable in size: the interwar US (top rate 24% in 1929 to 79% in 1936; Romer and Romer, WP p. 1), the 1964 US cut (top net-of-tax share 0.09 to 0.30; Goolsbee 1999, p. 34), and the UK from 1962 to 2003 (top-1% marginal rate including consumption taxes 79% in 1978, 53% in 2003; Brewer, Saez and Shephard 2010, p. 107).

## Evidence table

| Study | Sample | Rate change | Estimate | Channel | Elasticity concept |
|---|---|---|---|---|---|
| Moffitt and Wilhelm 2000 (NBER w6621; SSG 2012 p. 38) | US SCF panel 1983, 1989, high-income men | TRA86 cuts | Hours: essentially zero. AGI: 1.76-1.99 in Feldstein's method, 0.35-0.97 with instruments | Real (hours) vs reported | Hours elasticity; AGI ETI |
| Goolsbee 2000, JPE 108(2) (NBER w6333 abstract) | ~Several thousand US executives, 1991-95 | 1993 top-rate rise | Large short-run response, mostly timing of option exercises; little permanent effect | Timing | Short-run vs persistent ETI, pay |
| Kleven and Schultz 2014, AEJ:EP 6(4) | All Danish taxpayers, 1984-2005 | All reforms; 1987 reform largest | Labor income 0.05 (wage earners), 0.10 (self-employed), p. 274. Capital income 2-3x labor. Large-treatment DD 0.26, about 40% above small-treatment, p. 288. 1987 reform alone 0.11, 3-5x later reforms, p. 293 | Real plus reporting, broad Danish base | Labor and capital income elasticities |
| Martínez, Saez and Siegenthaler 2021, AER 111(2) (abstract) | Swiss tax holidays | Temporary zero tax | 0.025 overall; about 0.1 for high earners, 0.25 self-employed, attributed to avoidance | Real (intertemporal) | Frisch earnings elasticity, upper bound |
| Piketty, Saez and Stantcheva 2014, AEJ:EP 6(1) | 18 OECD countries 1960-2010; US CEO pay | Top-rate cuts since 1960 | Total 0.5 = real ≤0.2 + avoidance 0 + bargaining ≥0.3, p. 233. US top-1% share regressions 0.25-0.30, Table 1 p. 247. No correlation between top-rate cuts and growth, pp. 256-257. "Not sharply identified," p. 268 | Real, avoidance, bargaining | ETI split into three elasticities |
| Kleven, Landais, Saez and Schultz 2013 (NBER w18885; QJE 2014) | Danish foreigner scheme, 1991- | Preferential flat rate for 3 years | Migration elasticity of foreign top earners 1.5-2. Pre-tax earnings fall when the net-of-tax rate rises | Migration; bargaining | Migration elasticity |
| Zidar 2019, JPE 127(3) (abstract) | US states, postwar | Federal tax changes by income group | Employment effect of tax cuts for the top 10% is small | Real (aggregate) | Employment response |
| Goodman, Lim, Sacerdote and Whitten 2025, JPubE (NBER w28680 abstract) | US pass-through owners, 2018-19 | §199A deduction | Eligible business income +3-4%. Partnerships cut ineligible owner pay 10-15%. No measurable change in investment, wages to non-owners or employment | Reclassification; real | Reported income response |
| Gruber and Saez 2002, JPubE (NBER w7512) | US panel 1979-90 | 1981, 1986 reforms | All filers: taxable 0.40, broad 0.12 (Table 4). Above $100K: taxable 0.57 (SE 0.30), broad 0.17 (SE 0.24), n = 3,076 (Table 8). Itemizers 0.65 | Deductions | Taxable vs broad income |
| Kopczuk 2005, JPubE (NBER w10044; SSG p. 39) | US panel | 1980s reforms | 0.12 with no deductions available; 1.06 on the deductible-share interaction | Deductions | ETI as a function of base breadth |
| Weber 2014, JPubE 117 (via JCX-2-17 p. 4 n. 5) | US panel | TRA86 | Taxable 0.86 with lagged-income instruments | All | Taxable income |
| Kumar and Liang 2017 (Dallas Fed WP 1611) | US panel 1979-90 | 1980s reforms | Taxable about 0.7, broad about 0.2, allowing heterogeneous elasticities | All | Taxable vs broad |
| Saez, Slemrod and Giertz 2012, JEL 50(1) | Survey | | Long-run "best available estimates range from 0.12 to 0.40," p. 42 | All | Taxable income |
| Mertens and Montiel Olea 2018, QJE (NBER w19171) | US time series 1946-2012 | Narrative tax shocks | Aggregate 1.2 short run (WP p. 31). Top 1% 1.35 following year (Table 4, WP p. 26). Bottom 99% 1.01 | Includes intertemporal and demand effects | Short-run macro ETI |
| Saez 2017, Tax Policy and the Economy 31 (NBER w22798) | US SOI tabulations | 2013 rise: +6.5 pts labor, +9.5 pts capital | Short-run above 1 (retiming, gains and dividends). Medium-run (2011 vs 2015) about 0.25, weakly identified, WP p. 4. At most 20% of projected revenue lost | Timing; reported | Short- vs medium-run ETI, top 1% |
| Browne and Phillips 2017 (IFS W17/12); HMRC 2012 | UK self-assessment, top 1% | 40% to 50% rate, 2010 | HMRC 0.48 (WP p. 3). Re-estimates 0.31-0.95, frequently above 1 under small specification changes (abstract) | Forestalling; reported | Taxable income |
| Brewer, Saez and Shephard 2010, Mirrlees Review Dimensions ch. 2 | UK top 1%, 1962-2003 | METR 79% (1978) to 53% | Table 2.1 p. 109: DD 0.08 (1978-81), 0.86 (1962-78, rates rising), 0.64 (1978-2003), full time series 0.46 (SE 0.13) | All, including migration | Broad income (excludes gains) |
| Romer and Romer 2014, AEJ:EP (NBER w17860) | US top income slices, 1918-40 | Top rate 77% → 24% → 79% | Taxable 0.19 (t > 6), WP p. 16; 0.27 with lags. Gross income 0.11, WP p. 21. Highest robustness estimate 0.38, WP p. 22 | Mostly deductions; gains excluded | Taxable and gross income |
| Goolsbee 1999, BPEA 2:1999 | US SOI histograms | 1935 rise; 1950-51 rise; 1964 cut | 1935: −0.55 to −0.83 (Table 14, p. 32). 1950-51: about 0.15 (p. 33). 1964 cut (91% to 70%): about 0 (Table 20, p. 36) | All | Taxable income |
| Gordon and Slemrod 2000 (NBER w6576 abstract; SSG p. 10) | US time series since 1965 | Personal vs corporate rate gap | Reported personal income rises and corporate income falls when corporate rates rise relative to personal rates | Shifting to/from corporate base | Cross-base shifting |
| Alstadsæter, Jacob, Kopczuk and Telle 2016/2025 (NBER w22888) | Norwegian top business owners, linked firm data | 2006 dividend tax 0 → 28% | Realized personal income elasticity above 0.9. Accrual income including retained earnings about 0.5 (Table 1, WP pp. 24-25). Top 0.1% share more than doubles on accrual basis in some years | Retention in closely held firms | Realized vs accrual income |
| Alstadsæter, Kopczuk and Telle 2014, TPE 28 (NBER w19609 abstract) | Norwegian private firms | Same reform | After the reform, firms keep retaining earnings and build financial and durable assets: closely held firms act partly as tax shelters | Retention | Firm behavior |
| Harju and Matikka 2013 (Oxford CBT WP 13/13) | Finnish owners of private corporations | Dividend and wage rate changes | Income shifting is over two-thirds of the owners' ETI (abstract, WP p. 3) | Wage-to-dividend shifting | ETI decomposition |
| Le Maire and Schjerning 2013, JPubE 107 (EPRU WP 2012-04) | Danish self-employed | Kinks | More than half of bunching is intertemporal shifting via retained earnings; structural elasticity 0.14-0.20 | Retention (intertemporal) | Bunching elasticity |
| Smith, Yagan, Zidar and Zwick 2019, QJE (NBER w25442) | US pass-through owners | | About three-quarters of top pass-through profit is owner human-capital income; the data support tax-motivated recharacterization of pay as profit (WP p. 29) | Pay-to-profit relabeling | Income composition |
| Agersnap and Zidar 2021, AER: Insights 3(4) (NBER w27705) | US states | State gains-tax changes | Long-run revenue-maximizing capital gains rate 38-47%, under unlimited deferral and step-up at death (abstract; WP p. 2) | Gains realization | Realization elasticity |
| Alstadsæter, Johannesen and Zucman 2019, AER (NBER w23772) | Scandinavia, leaked offshore data | | About 3% of personal taxes evaded on average, close to 30% in the top 0.01% of wealth | Evasion (level) | Not an elasticity |
| Guyton, Langetieg, Reck, Risch and Zucman 2021/2023 (NBER w28542) | US random and operational audits | | Offshore and pass-through evasion raises top-1% unreported income by 50% | Evasion (level) | Not an elasticity |
| Rauh and Shyu 2024, AEJ:EP (NBER w26349) | California, Prop 30 | +up to 3 pts state top rate | 0.8% of the top-bracket base left in 2013. Stayers: 2.5-3.2. 45% of windfall revenue lost in year 1, 61% in two years | Migration; state-level reporting | State-level ETI |
| Young, Varner, Lurie and Prisinzano 2016, ASR (per FINDINGS 3.9, not re-read) | US millionaires | State taxes | Interstate migration elasticity about 0.1 | Migration | Migration elasticity |

## 1. Work response at the top

No study shows large cuts in hours or effort by high earners.

- **Hours.** Moffitt and Wilhelm found no hours response by high-income men to TRA86, while their reported incomes rose sharply (SSG p. 38). SSG conclude that visible responses are "generally due to retiming or avoidance, with no compelling evidence of real economic responses" (p. 38).
- **Earnings in a broad-base system.** Danish labor-income elasticities are 0.05 for wage earners and 0.10 for the self-employed. They rise to about 0.26 for the largest reform treatment (Kleven and Schultz, pp. 274, 288).
- **Intertemporal.** The Swiss tax holidays give 0.025 overall and about 0.1 for high earners. The authors attribute the high-earner response to avoidance (Martínez, Saez and Siegenthaler).
- **Aggregate.** Piketty, Saez and Stantcheva find no correlation between top-rate cuts and growth across countries (pp. 256-257), so real effort is at most 0.2. Zidar finds small employment effects from top-10% tax cuts. Goodman et al. find no real-activity change from §199A.
- **Evidence for real responses.** Mertens and Montiel Olea find short-run elasticities of 1.2-1.35 and GDP effects. Their estimates are short-run, include demand and timing effects (WP p. 31), and are as large for the bottom 99% (1.01) as for the top 1% (1.35). Micro evidence finds near-zero responses for the bottom 99%, which argues against reading the top-1% figure as a long-run top-earner parameter. Akcigit et al. (QJE 2022) find that top taxes reduce patenting and move inventors; this is the best-documented real channel at the top (abstract only; magnitudes not checked).

The engine's assumption of no hours or GDP response at the top matches this evidence. An effort elasticity of 0.1-0.2 is the defensible ceiling.

## 2. Reported-income response by channel

- **Timing.** Timing responses are large and temporary. In 2012-13 the short-run elasticity was above 1, then about 0.25 in the medium run (Saez 2017). After the UK 50p rate, forestalling made the elasticity estimates range from 0.31 to above 1 (Browne and Phillips). Executives' 1993 response was mostly the timing of option exercises (Goolsbee 2000). In the Accord, timing matters for the transition year and for gains realized before enactment. It does not change the long-run elasticity.
- **Gains realization.** Gains are 25-56% of income above $1M (FINDINGS 3.9). Under current law, the long-run revenue-maximizing gains rate is 38-47% (Agersnap and Zidar). That estimate assumes unlimited deferral and step-up at death. Taxing gains at death removes step-up, but holding a gain for decades still defers tax at an 82% rate. The engine applies the same 0.15 to gains as to wages, while the gains literature implies a larger response. This is the largest single gap between the evidence and the engine.
- **Deductions.** The deduction margin is large in narrow-base systems and goes away in broad ones. Above $100K, the elasticity is 0.57 for taxable income and 0.17 for broad income (Gruber and Saez, Table 8). Kopczuk finds 0.12 when no deductions are available. In the interwar US, taxable income responded at 0.19 and gross income at 0.11 (Romer and Romer, WP p. 21). The Accord's base removes this margin. The right concept for the Accord is therefore the broad-income elasticity.
- **Shifting into closely held companies.** This channel is large wherever business owners can keep profits inside a company; see section 4.
- **Evasion.** Evasion at the top is large in level: close to 30% of taxes for the top 0.01% (Alstadsæter, Johannesen and Zucman), and 50% more unreported income for the top 1% than random audits show (Guyton et al.). No study estimates how evasion changes with the rate at these income levels.
- **Migration.** The federal migration response is small because the US taxes citizens wherever they live. Interstate migration is about 0.1 (Young et al.). The 1.5-2 elasticity for foreigners in Denmark (Kleven et al.) and California's 2.5-3.2 for stayers (Rauh and Shyu) measure margins that are much easier to use than leaving the federal system: a preferential scheme, and state residence and sourcing.
- **Pay bargaining.** Piketty, Saez and Stantcheva put bargaining at 0.3 or more, from CEO pay and cross-country data. Kleven et al. find that pre-tax earnings fall when Danish foreigners' net-of-tax rate rises. Both sets of authors call the evidence suggestive (PSS p. 268). Under bargaining, top reported income falls and part of it reappears as other people's pay. The engine models the fall but not the recapture.

## 3. Base breadth, enforcement and very large rate changes

- **The ETI depends on the tax system.** The elasticity is not a preference parameter; it depends on base breadth and enforcement (Slemrod and Kopczuk 2002; SSG p. 40; Kopczuk 2005). Kleven and Schultz attribute Denmark's low elasticities, at very high marginal rates, to broad bases and third-party reporting (p. 299). The Accord's broad base supports a low elasticity. Its lack of a corporate income tax works the other way, because profits kept inside a company escape the 82% rate until realization.
- **Constant elasticity is a convention.** No study estimates how the elasticity changes as the rate rises. Large reforms produce larger elasticities than small ones (Kleven and Schultz, +40%; Chetty frictions). Constant elasticity in the net-of-tax rate already implies a large response here: at 0.25, reported top income falls 27% with the engine's rates and 38% with Medicare and state included.
- **High-rate eras.**
  - Interwar US, top rate 24% to 79%: 0.19, with 0.38 as the highest robustness estimate (Romer and Romer, WP pp. 16, 22). Avoidance in that era ran through personal holding companies that retained income at low corporate rates (WP p. 10), which is the same channel the Accord opens.
  - US 1950-51: about 0.15. The 1964 cut from 91% to 70%: about 0 (Goolsbee 1999). At 91%, little income was reported in the top bracket. The base was narrow, and capital gains were taxed at 25%. A low response at that margin measures income that had already left the base.
  - UK 1962-78, rates rising to 83% on earnings and 98% on investment income: DD 0.86. Full UK series: 0.46 (Brewer, Saez and Shephard, Table 2.1).
  - Piketty, Saez and Stantcheva note that top shares do not track top rates in the 1960s (p. 268).
  - Across these eras, estimates range from about 0 to 0.86. Low estimates come from narrow-base regimes where income could be kept out of the base.

## 4. Retained earnings when there is no corporate income tax

The retention channel is the largest documented avoidance margin for owner-managers.

- **Norway, 2006 dividend tax (0 to 28%).** The elasticity of realized personal income is above 0.9. Counting retained earnings as the owner's income cuts it to about 0.5 (Alstadsæter, Jacob, Kopczuk and Telle, Table 1). Retention is therefore about half the measured response. After the reform, firms kept accumulating financial and durable assets (Alstadsæter, Kopczuk and Telle 2014).
- **Denmark, self-employed.** More than half of bunching at kinks is intertemporal shifting through retained earnings (Le Maire and Schjerning).
- **Finland.** Shifting is over two-thirds of owners' ETI (Harju and Matikka). In Finland the shift is from wages to dividends, both taxed, not into retention.
- **US.** Income moved between the corporate and personal bases as their relative rates changed (Gordon and Slemrod). Pass-through owners relabel pay as profit (Smith et al.). S corporations did not cut owner wages under §199A, while partnerships cut ineligible owner pay 10-15% (Goodman et al.).

Every sample above had a corporate tax, which narrowed the gain from retaining profits. Norway's wedge was the 28% dividend tax. The Accord's wedge is the full 82% until realization, partly offset by Growth Tax dilution and the tax at death (FINDINGS 3.9: 4.5x after 30 years, 3.5x after dilution). No sample has a wedge that large.

## 5. Should lost income come off at the marginal or the average rate?

The marginal rate. Lost reported income changes revenue by τ·dz, where τ is the marginal rate (SSG eq. 3, p. 7; Saez 2017, WP p. 39). JCT defines the ETI as the response of taxable income to the marginal net-of-tax rate (JCX-2-17, p. 3). JCT runs its tax calculator once under present law and once under the proposal (Revenue Estimating Process 2019, slide 12), so changed income is taxed through the full schedule. For a large change, the exact equivalent is T(z) − T(z·f), not T(z)·(1 − f). The engine's form amounts to an income-form ETI of 0.108, not 0.15 (static snapshot, filers above $200K).

The defensible reason to lose less than τ·dz is fiscal externality. Shifted income taxed in another base or another year reduces the loss to (τ − s·t)·dz (SSG eqs. 8-9, p. 10). In the Accord, s·t comes from retained profits taxed at death or through Growth Tax dilution, and from bargained pay taxed in other people's hands. Scaling tax by the factor does not model either. Neither CBO nor JCT publishes its top-earner ETI. CBO says its rate options include shifting to deferred forms and nonreporting (budget option 54787). JCX-2-17 says JCT uses "existing elasticity of taxable income analysis" in conventional estimates (p. 20).

The literature also defines the rate to include state income tax, Medicare and sales taxes. SSG's 42.5% top rate is built that way (p. 8 n. 12), and Brewer, Saez and Shephard include consumption taxes (Table 2.1).

## Central value and range

Recommended: **central 0.25, low 0.15, high 0.50**, each applied to income. The concept is a broad-income elasticity for filers above about $200K.

- **Low, 0.15.** The low end of US broad-income estimates for top earners: Gruber and Saez 0.17, Kopczuk 0.12, Romer and Romer gross income 0.11, Goolsbee 1950s 0.15. This holds only if retained profits of closely held companies are attributed to owners. Without those rules, no estimate in the table supports a value this low.
- **Central, 0.25.**
  - The middle of the top-earner, broad-base, longer-run estimates: Saez 2017 medium run 0.25; Piketty, Saez and Stantcheva US top-1% regressions 0.25-0.30; Kumar and Liang broad income 0.2; SSG midpoint 0.25 (p. 42).
  - Two adjustments raise it: the Accord's change is 3.5x TRA86 in log terms (Kleven and Schultz: larger reforms yield about 40% more), and the absent corporate tax opens a retention wedge that doubled Norway's realized elasticity.
  - Two adjustments lower it: citizenship taxation removes most migration, and taxing gains at death removes step-up.
- **High, 0.50.** Studies where top earners could move or retain income: UK top 1% 0.46; Norway accrual 0.5; Weber 0.86 on taxable income; Piketty, Saez and Stantcheva total 0.5. If the bargaining share is real, part of this reappears below $200K and is not lost revenue.

Gains realization is the weak point. A single value for wages and gains understates the gains response. That needs either a separate realization elasticity or a judgment that death-time taxation brings gains close to wages.

### Engine results (normal growth, current working tree, Year-35 debt held by the public, % of GDP)

The current working tree's default is 90.6 at Year 35. FINDINGS 3.9 reported 86.5 on an earlier tree.

| Case | Year 10 | Year 35 | Peak (year) | Income-side revenue, Yr 10, % GDP |
|---|---|---|---|---|
| Engine default (tax × factor, 0.15) | 96.8 | 90.6 | 100.7 (4) | 12.06 |
| Engine form, 0.25 | 106.2 | 100.2 | 106.2 (10) | 10.99 |
| Income form, low 0.15 | 102.1 | 96.5 | 103.5 (5) | 11.41 |
| Income form, central 0.25 | 115.2 | 129.5 | 129.5 (35) | 10.05 |
| Income form, high 0.50 | 139.2 | 230.2 | 230.2 (35) | 7.60 |
| Income form + Medicare and state, low 0.15 | 111.6 | 117.6 | 117.6 (35) | 10.42 |
| Income form + Medicare and state, central 0.25 | 128.0 | 178.3 | 178.3 (35) | 8.74 |
| Income form + Medicare and state, high 0.50 | 154.0 | 318.1 | 318.1 (35) | 6.13 |

All rows hold the default top rate fixed. At 0.25 and above, that rate is past the revenue peak (FINDINGS 3.9), so these rows show the cost of the current schedule, not of the best schedule at each elasticity. No row includes recapture of shifted or bargained income.

## Not verified

- Moffitt and Wilhelm 2000, Goolsbee 2000 and Gordon and Slemrod 2000. The NBER PDFs are image scans, so these claims rest on NBER abstracts and SSG's summary, without table numbers.
- Weber's broad-income 0.48. Only the 0.86 taxable figure was checked (via JCX-2-17).
- Le Maire and Schjerning's 0.14-0.20 and "more than half." These come from the 2012 working-paper abstract and a secondary summary.
- Young et al. 2016. Carried from FINDINGS 3.9, not re-read.
- Magnitudes in Akcigit et al. 2022.
- HMRC 2012's 0.48. Read through Browne and Phillips.
- Harju and Matikka's journal of publication.
- The ETI values CBO, JCT and Treasury use. None publishes a top-earner ETI; Treasury OTA was not checked.
- TCJA top-rate evidence. No study isolates the individual top-rate cut from 39.6% to 37%.
- How evasion responds to the rate at the top. No estimate exists.
