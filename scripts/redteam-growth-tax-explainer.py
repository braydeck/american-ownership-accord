"""Build docs/handoffs/red-team/growth-tax-explainer.html from its source page and the red-team outputs.
Figures come from scripts/output/redteam-growth-tax-*.json where a run exists; the rest are the values
filed in docs/handoffs/red-team/FINDINGS.md items 4.1-4.7 (2026-12-04). Run from the repo root."""
import json

O = 'scripts/output/redteam-growth-tax-'
acc = json.load(open(O + 'accounting.json'))
firms = json.load(open(O + 'firms.json'))
pricing = json.load(open(O + 'pricing.json'))
base = json.load(open(O + 'base.json'))

eng_acc = next(r for r in acc['runs'] if r['label'] == 'engine' and r['growthCase'] == 'central')
cb = eng_acc['creditBalancePctGdp']
pts = {int(k[1:]): v for k, v in cb.items()}
credit = []
ks = sorted(pts)
for t in range(1, 36):  # straight-line between the years the run reports
    lo = max(k for k in ks if k <= t); hi = min(k for k in ks if k >= t)
    credit.append(pts[lo] if hi == lo else pts[lo] + (pts[hi] - pts[lo]) * (t - lo) / (hi - lo))

fr = {r['label']: r for r in firms['runs'] if r['growthCase'] == 'central'}
pc = next(c for c in pricing['cases'] if c['label'] == 'engine groups')
p9 = pc['enactmentPrice']['r9']
exc = round(p9['transfersPvPct'] * p9['exciseShareOfTransfersPv'] / 100, 1)
scr = round(p9['transfersPvPct'] - exc, 1)
dy = {r['label']: r['dY35'] for r in pc['runs']}
eng_b = next(r for r in base['runs'] if r['label'] == 'engine' and r['growthCase'] == 'central')
scaled = next(r for r in base['runs'] if r['label'] == 'credit scaled to real growth' and r['growthCase'] == 'central')
infl = {r['label']: r for r in base['runs'] if r['label'].startswith('inflation')}
sp = eng_b['split20']
credited = round(sp['realShareOfRise'] * sp['creditShareOfReal'] / 100, 1)
d46 = round(fr['1,000 firms, volatility 31%']['debt']['y35'] - fr['engine (10 smooth groups, +/-4%)']['debt']['y35'], 1)
d44 = round(scaled['debt']['y35'] - eng_b['debt']['y35'], 1)
# Federal capital gains tax ($B, Treasury OTA via Tax Foundation) and nominal GDP ($B, BEA via FRED GDPA), 2015-2024.
CG_TAX = [137.908, 128.952, 140.806, 170.075, 168.797, 185.603, 304.803, 336.299, 207.666, 206.560]
GDP_NOM = [18295.0, 18804.9, 19612.1, 20656.5, 21540.0, 21375.3, 23745.8, 26059.7, 27825.9, 29381.0]
CG_LAW = round(sum(t / g for t, g in zip(CG_TAX, GDP_NOM)) / len(CG_TAX) * 100, 2)
cg_lo, cg_hi = dy['noPricing, equity share 0.68'], dy['4.7 full pricing 0.77 + 4.8']  # sourced 2026-12-04; high end net of 4.8

D = {
  'tally': [
    {'id': 'f47', 'name': '4.7 Capital gains the trusts earn', 'sub': 'taxed as filers\' gains', 'status': 'Accepted', 'v': cg_hi},
    {'id': 'f42', 'name': '4.2 Income the trusts receive', 'sub': 'taxed as filers\' income', 'status': 'Accepted', 'open': 0, 'v': 2.5},
    {'id': 'f44', 'name': '4.4 Investment credit', 'sub': 'scaled to the engine\'s growth', 'status': 'Accepted', 'open': 0, 'v': d44},
    {'id': 'f43', 'name': '4.3 Codetermination credits', 'sub': 'last 35 years as stated', 'status': 'Accepted', 'open': 0, 'v': -0.1},
    {'id': 'f41', 'name': '4.1 Stake measured on shares', 'sub': 'not debt plus shares', 'status': 'Accepted', 'open': 0, 'v': -0.3},
    {'id': 'f46', 'name': '4.6 Firm-by-firm swings', 'sub': 'instead of 10 smooth groups', 'status': 'Accepted', 'open': 0, 'v': d46},
    {'id': 'f45', 'name': '4.5 Inflation', 'sub': 'engine follows Fisher', 'status': 'Accepted, no fix', 'open': 0, 'v': None},
  ],
  'figs41': [['9.8%', 'fund\'s share of companies at Year 10, against 8.3%'], ['−0.3', 'points of Year-35 debt'], ['$988', 'Year-30 citizen grant, against $1,195']],
  'debtShare': 0.231,
  'trustShareY35': 0.38,
  'split': [
    {'c': 's1', 'v': round(sp['inflationShareOfRise']), 'l': 'Inflation'},
    {'c': 's2', 'v': round(credited), 'l': 'Credited investment'},
    {'c': 's3', 'v': round(100 - round(sp['inflationShareOfRise']) - round(credited)), 'l': 'Real growth above invested capital'},
  ],
  'qplus': [
    {'name': 'R&D counted as the only intangible (2015)', 'parts': [{'c': 's3', 'v': 61}, {'c': 's2', 'v': 25}, {'c': 's1', 'v': 15}]},
    {'name': 'Organization capital counted too (after 2001)', 'parts': [{'c': 's3', 'v': 31}, {'c': 's1', 'v': 69}]},
  ],
  'infl': [['1.5%', infl['inflation 1.5%']['split20']['inflationShareOfBaseAfterCredit'], infl['inflation 1.5%']['amcfOwnPct']['y20']],
           ['2.5% (engine)', sp['inflationShareOfBaseAfterCredit'], eng_b['amcfOwnPct']['y20']],
           ['3.5%', infl['inflation 3.5%']['split20']['inflationShareOfBaseAfterCredit'], infl['inflation 3.5%']['amcfOwnPct']['y20']]],
  'illusHow': [100, 106, 112, 108, 115, 122, 118, 128],
  'illusRecover': [100, 125, 95, 85, 90, 100, 112, 125],
  'ownEng': fr['engine (10 smooth groups, +/-4%)']['amcfOwnPath'][:35],
  'own20': fr['1,000 firms, volatility 20%']['amcfOwnPath'][:35],
  'own31': fr['1,000 firms, volatility 31%']['amcfOwnPath'][:35],
  'credit': [round(v, 1) for v in credit],
  'own47': pc['ownershipPath'],
  # Current law: federal tax on capital gains, 2015-2024 (Treasury OTA via Tax Foundation) / nominal GDP (BEA, FRED GDPA).
  'cgLaw': CG_LAW,
  'cg47': {'asIs': pricing['capGainsPath']['modelAsIs'], 'corr': pricing['capGainsPath']['corrected'], 'ceil': pricing['capGainsPath']['correctedCeiling']},
  'debt47': {'asIs': pricing['capGainsPath']['debt']['modelAsIs'], 'corr': pricing['capGainsPath']['debt']['corrected']},
  'walk': [
    {'name': ['Today', ''], 'v': 100, 'total': 1},
    {'name': ['Corporate', 'tax ends'], 'v': p9['revaluationLessLandPct']},
    {'name': ['Worker trust', 'gets 21%'], 'v': -exc},
    {'name': ['AMCF gets', 'up to 21%'], 'v': -scr},
    {'name': ['Price the day', 'law passes'], 'v': round(100 + p9['full'], 1), 'total': 1},
  ],
  'figs47': [[f"{pricing['capGainsPath']['modelAsIs'][34]:.2f}% → {pricing['capGainsPath']['corrected'][34]:.2f}%", 'of GDP in capital gains tax at Year 35, model vs corrected'],
             [f"+{dy['4.7 full pricing 0.77 + 4.8']:.1f}", 'points of Year-35 debt, net of the withdrawal tax'],
             [f"+{dy['4.7 full pricing 0.77, every unit gain sold each year (ceiling)']:.1f}", 'points even if every citizen sold every year\'s gain on their units']],
  'decide': [
    ['f41', '4.1 Stake measured on shares', 'Accepted 12-04', '−0.3', 'Ownership, caps, value and payout yield on equity; revaluation on equity only'],
    ['f42', '4.2 Income the trusts receive', 'Accepted 12-04', '+2.5', 'Filers\' dividends and business income scaled by the private share; profit-sharing added to wages'],
    ['f43', '4.3 Codetermination credits', 'Accepted 12-04', '−0.1', 'Reword §1.2: the Equity Excise moves 21% of existing value'],
    ['f44', '4.4 Investment credit', 'Accepted 12-04', f'{d44:+.1f}'.replace('-', '−'), 'Scale the credit with real growth'],
    ['f45', '4.5 Inflation', 'Accepted 12-04', 'none', 'No Growth Tax change; inflation sensitivity recorded under the reporting audit'],
    ['f46', '4.6 Firm-by-firm swings', 'Accepted 12-04', f'{d46:+.1f}'.replace('-', '−'), '1,000 firms, 31% swings central, 20% low'],
    ['f47', '4.7 Capital gains the trusts earn', 'Accepted 12-04', f'+{cg_hi:.1f}', 'Scale the 77% of capital gains on assets the trusts own a part of by private holders\' gains; markets price the law at enactment'],
    ['f48', '4.8 Withdrawal tax', 'Accepted 12-04', '−0.1', 'Collect the tax on non-qualified AMCF withdrawals in the engine'],
  ],
}
from urllib.parse import quote
def sch(t): return 'https://scholar.google.com/scholar?q=' + quote(t)
def fred(sid): return f'https://fred.stlouisfed.org/series/{sid}'
FIND = 'docs/handoffs/red-team/FINDINGS.md'
D['items'] = [
  {'id': '4.1', 'sec': 'f41', 'ruled': 'Accepted 2026-12-04 in chat ("agreed on both open q\'s"), with the lower citizen grant. The healthcare supplement session applies it.',
   'src': [{'t': 'Fed Z.1 nonfinancial corporate debt securities and loans (FRED BCNSDODNS)', 'url': fred('BCNSDODNS')},
           {'t': 'Fed Z.1 nonfinancial corporate equity at market value (FRED NCBEILQ027S)', 'url': fred('NCBEILQ027S'), 'note': 'Debt 23.1% of equity plus debt, 2015-2025 average; 17.4% at 2025Q4'},
           {'t': 'Engine lines', 'code': 'src/lib/fiscal-engine.js startingEvRatio, scrip caps, ownership updates, combinedYield'},
           {'t': 'Research note recommending yield on equity', 'code': 'docs/a5-a6-research-2026-10-07.md §6.2'},
           {'t': 'Script and output', 'code': 'scripts/redteam-growth-tax-accounting.mjs → scripts/output/redteam-growth-tax-accounting.json'}]},
  {'id': '4.2', 'sec': 'f42', 'ruled': 'Accepted 2026-12-04 in chat, central case: the engine\'s own payout path with profit-sharing added to wages.',
   'src': [{'t': 'IRS SOI Table 1.4, tax year 2022 (dividends, partnership and S corporation income, wages by AGI)', 'url': 'https://www.irs.gov/pub/irs-soi/22in14ar.xls'},
           {'t': 'Chetty and Saez (2005), "Dividend Taxes and Corporate Behavior", QJE', 'url': sch('Chetty Saez 2005 Dividend Taxes and Corporate Behavior 2003 dividend tax cut'), 'note': 'Dividends rose about 20% after the 2003 cut (old view)'},
           {'t': 'Smith, Yagan, Zidar and Zwick (2019), "Capitalists in the Twenty-First Century", QJE', 'url': sch('Smith Yagan Zidar Zwick Capitalists in the Twenty-First Century'), 'note': 'About three-quarters of top pass-through profit is owners\' own work'},
           {'t': 'Script and output', 'code': 'scripts/redteam-growth-tax-capital-income.mjs → scripts/output/redteam-growth-tax-capital-income.json'}]},
  {'id': '4.3', 'sec': 'f43', 'prop': 'No engine change. Reword Canonical §1.2: shareholders keep 79% of new value and all pre-existing value under the Growth Tax, while the Equity Excise moves 21% of existing value in firms over $10M to worker trusts within five years.',
   'src': [{'t': 'Canonical §1.2-1.3 (credits drawn down after the ramp; "100% of pre-existing value")', 'code': 'docs/American Ownership Canonical.md'},
           {'t': 'Engine credit lines', 'code': 'src/lib/fiscal-engine.js creditGenerated, creditUsed, creditBalance'},
           {'t': 'Script and output (credit balance by year, credits limited to the firms that earned them)', 'code': 'scripts/redteam-growth-tax-accounting.mjs'}]},
  {'id': '4.4', 'sec': 'f44', 'prop': f'Scale the investment credit with real GDP growth: 0.795% of value × growth ÷ 2.5%, about 1.16% at the engine\'s growth. Year-35 debt {d44:+.1f} points; Year-30 grant −3%.',
   'src': [{'t': 'BEA private nonresidential fixed investment (FRED PNFIA)', 'url': fred('PNFIA')},
           {'t': 'BEA consumption of fixed capital, private nonresidential (FRED A753RC1A027NBEA)', 'url': fred('A753RC1A027NBEA'), 'note': 'Net investment 2.77% of GDP, 2015-2024'},
           {'t': 'BEA real GDP (FRED GDPCA)', 'url': fred('GDPCA'), 'note': 'Grew 2.53% a year, 2015-2024'},
           {'t': 'BEA current-cost net stock, private nonresidential fixed assets (FRED K1NTOTL1ES000)', 'url': fred('K1NTOTL1ES000'), 'note': '1.24 × GDP'},
           {'t': 'Crouzet and Eberly (2023), "Rents and Intangible Capital: A Q+ Framework", Journal of Finance 78(4)', 'url': 'https://www.nber.org/papers/w28988', 'note': 'Shares quoted from the published text: 61/25/15 with R&D only (2015); 69% intangible terms with organization capital (after 2001)'},
           {'t': 'Peters and Taylor (2017), "Intangible capital and the investment-q relation", JFE 123(2)', 'url': 'https://econpapers.repec.org/RePEc:eee:jfinec:v:123:y:2017:i:2:p:251-272'},
           {'t': 'Barkai (2020), "Declining Labor and Capital Shares", Journal of Finance', 'url': sch('Barkai Declining Labor and Capital Shares')},
           {'t': 'De Loecker, Eeckhout and Unger (2020), "The Rise of Market Power and the Macroeconomic Implications", QJE', 'url': sch('De Loecker Eeckhout Unger Rise of Market Power Macroeconomic Implications')},
           {'t': 'Mirrlees Review (2011), Tax by Design, ch. 17; de Mooij and Devereux (2011), ITAX: neutral business-tax benchmarks', 'url': sch('de Mooij Devereux 2011 applied analysis of ACE and CBIT reforms in the EU')},
           {'t': 'Script and output', 'code': 'scripts/redteam-growth-tax-base.mjs → scripts/output/redteam-growth-tax-base.json'}]},
  {'id': '4.5', 'sec': 'f45', 'prop': 'No change to the Growth Tax. Send the engine-wide inflation sensitivity (14-23 points of Year-35 debt per point of inflation, outside the Growth Tax) to the reporting audit.',
   'src': [{'t': 'Katz, Lustig and Nielsen (2017), "Are Stocks Real Assets? Sticky Discount Rates in Stock Markets", RFS 30(2)', 'url': 'https://www.gsb.stanford.edu/faculty-research/publications/are-stocks-real-assets-sticky-discount-rates-stock-markets'},
           {'t': 'Cohen, Polk and Vuolteenaho (2005), "Money Illusion in the Stock Market: The Modigliani-Cohn Hypothesis", QJE', 'url': sch('Cohen Polk Vuolteenaho Money Illusion in the Stock Market Modigliani-Cohn Hypothesis')},
           {'t': 'Modigliani and Cohn (1979), "Inflation, Rational Valuation and the Market", FAJ; Fama (1981), "Stock Returns, Real Activity, Inflation, and Money", AER', 'url': sch('Fama 1981 Stock Returns Real Activity Inflation and Money')},
           {'t': 'Script and output (inflation runs and the near-zero-rate comparison)', 'code': 'scripts/redteam-growth-tax-base.mjs'}]},
  {'id': '4.6', 'sec': 'f46', 'prop': f'Replace the 10 smooth groups with 1,000 firms whose values swing 31% a year (20% in the low case). Year-35 debt {d46:+.1f} points: −2.1 from the swings, −0.5 and the $1,601 Year-30 grant from equal firms in place of the groups. Sizing new firms\' volatility comes next.',
   'src': [{'t': 'Campbell, Lettau, Malkiel and Xu (2023), "Idiosyncratic Equity Risk Two Decades Later", Critical Finance Review 12', 'url': 'https://www.nber.org/papers/w29916', 'note': 'Value-weighted firm-level volatility 28% and industry 14% since 1997 (WP p. 3)'},
           {'t': 'Brandt, Brav, Graham and Kumar (2010), "The Idiosyncratic Volatility Puzzle: Time Trend or Speculative Episodes?", RFS', 'url': sch('Brandt Brav Graham Kumar idiosyncratic volatility puzzle time trend or speculative episodes'), 'note': 'The low case'},
           {'t': 'Domar and Musgrave (1944), "Proportional Income Taxation and Risk-Taking", QJE', 'url': sch('Domar Musgrave 1944 Proportional Income Taxation and Risk-Taking')},
           {'t': 'Langenmayr and Lester (2018), "Taxation and Corporate Risk-Taking", The Accounting Review', 'url': sch('Langenmayr Lester Taxation and Corporate Risk-Taking Accounting Review')},
           {'t': 'Canonical §1.1, "Competitive Dynamics: No Asymmetry Between New and Existing Firms"', 'code': 'docs/American Ownership Canonical.md'},
           {'t': 'Script and output (seeds 42, 43, 44)', 'code': 'scripts/redteam-growth-tax-firms.mjs → scripts/output/redteam-growth-tax-firms.json'},
           {'t': 'High-water mark window test (3-year, 5-year, permanent)', 'code': 'scripts/redteam-growth-tax-hwm.mjs → scripts/output/redteam-growth-tax-hwm.json'}]},
  {'id': '4.7', 'sec': 'f47', 'prop': f'Lower the 77% of capital-gains revenue that comes from assets the trusts own a part of in line with private holders\' gains, and collect the withdrawal tax (4.8). Markets price the law at enactment (central). Year-35 debt +{cg_hi:.1f} points net (+{dy["4.7 no pricing 0.77 + 4.8"]:.1f} without enactment pricing; about 1.3 less if the share is 68%; +{dy["4.7 full pricing 0.77, every unit gain sold each year (ceiling)"]:.1f} if every citizen sold every year\'s gain).',
   'src': [{'t': 'IRS SOI, Sales of Capital Assets Reported on Individual Tax Returns, 2013-2015 (Feb 2022), Figure D', 'url': 'https://www.irs.gov/pub/irs-soi/soi-a-soca-id2205.pdf', 'note': 'Net gains by asset type, $1,956B over 3 years: pass-through 47%, stock 19%, fund distributions 11%, entity interests 5%, real estate and land 8%'},
           {'t': 'IRS SOI partnership Table 1, 2013-2015: net long-term capital gain by sector', 'url': 'https://www.irs.gov/statistics/soi-tax-stats-partnership-statistics-by-sector-or-industry', 'note': 'Finance and holding companies 90%, real estate 6%, operating businesses 4%'},
           {'t': 'Fed Z.1: foreign equities held by US residents (FRED BOGZ1LM263164100Q), all corporate equities (BOGZ1LM893064105Q), US equities held abroad (BOGZ1LM263064105Q)', 'url': fred('BOGZ1LM263164100Q'), 'note': 'Foreign stock 17% of US residents\' equity, 2025Q4 (22% in 2013-15)'},
           {'t': 'Share calculation', 'code': 'scripts/redteam-growth-tax-gains-share.py → scripts/output/redteam-growth-tax-gains-share.json'},
           {'t': 'Wagner, Zeckhauser and Ziegler (2018), "Company stock price reactions to the 2016 election shock", JFE', 'url': sch('Wagner Zeckhauser Ziegler Company stock price reactions to the 2016 election shock')},
           {'t': 'Auerbach and Hassett (2007), on the 2003 dividend tax cut and firm values', 'url': sch('Auerbach Hassett 2003 dividend tax cuts and the value of the firm event study')},
           {'t': 'DellaVigna and Pollet (2007), "Demographics and Industry Returns", AER', 'url': sch('DellaVigna Pollet Demographics and Industry Returns')},
           {'t': 'Tax Foundation, Federal Capital Gains Tax Collections, 1954-2024 (Treasury OTA data)', 'url': 'https://taxfoundation.org/data/all/federal/federal-capital-gains-tax-collections-historical-data/', 'note': f'Current law 2015-2024: 0.69% to 1.29% of GDP, average {CG_LAW}%'},
           {'t': 'BEA nominal GDP, annual (FRED GDPA)', 'url': fred('GDPA')},
           {'t': 'IRS SOI, Sales of Capital Assets 2013-2015, Table 2B: corporate stock gains by AGI', 'url': 'https://www.irs.gov/statistics/soi-tax-stats-sales-of-capital-assets-reported-on-individual-tax-returns', 'note': 'Net stock gains a year: AGI under $100K $6.8B, $100K-$500K $28.9B, $500K+ $91.0B'},
           {'t': 'Federal Reserve Distributional Financial Accounts: corporate equities and mutual fund shares by income percentile, 2013-15', 'url': 'https://www.federalreserve.gov/releases/z1/dataviz/dfa/', 'note': 'Stock gains realized a year as a share of holdings: bottom 80% 0.26%, 80th-99th 0.34%, top 1% 1.28%'},
           {'t': 'Engine withdrawal assumption: share of each grant cashed out, by income group (unsourced)', 'code': 'src/lib/demographics.js AMCF_LIQ_BASE'},
           {'t': 'Engine capital gains line (fixed share of GDP)', 'code': "src/lib/fiscal-engine.js capGainsTax; src/lib/brackets.js cgShare"},
           {'t': 'Script and output', 'code': 'scripts/redteam-growth-tax-pricing.mjs → scripts/output/redteam-growth-tax-pricing.json'}]},
  {'id': '4.8', 'sec': 'f48', 'prop': 'Collect the tax on non-qualified AMCF withdrawals in the engine, at the withdrawing households\' marginal rates, matching the household model. Run: −0.1 points of Year-35 debt.',
   'src': [{'t': 'Canonical, Liquidation Mechanics and Tax Treatment (half of withdrawals qualified)', 'code': 'docs/American Ownership Canonical.md'},
           {'t': 'Household model taxes the non-qualified half', 'code': 'src/lib/household-model.js extraIncome, AMCF_QUALIFIED_SHARE'},
           {'t': 'Engine records withdrawals with no revenue line', 'code': 'src/lib/fiscal-engine.js citizenWithdrawals'}]},
]
# Items 4.9-4.12 (filed 2026-12-04): Year-35 debt change by case, central growth, from each item's own run.
rv = json.load(open(O + 'revaluation.json'))
ik = json.load(open(O + 'intake.json'))
ov = json.load(open(O + 'ownership-value.json'))
wd = json.load(open(O + 'withdrawals.json'))
rvc = {c['label']: c for c in rv['cases'] if c['growthCase'] == 'central'}
pr98 = next(c for c in pricing['cases'] if c['label'] == 'engine groups, revaluation 9.8% (4.9 proposal)')
r47 = lambda c: next(r for r in c['runs'] if r['label'] == '4.7 full pricing 0.77 + 4.8')['debt']['y35']
d49_with47 = round(r47(pr98) - r47(pc), 1)  # 4.9's effect with 4.7 in place
D['bars49'] = [{'l': f"{c['revaluationPct'] * 100:g}%: {lab}", 'v': c['dDebtY35'], 'eng': c['revaluationPct'] == 0.18} for lab, c in [
    ('statutory rate, owners keep all', rvc['statutory full capitalization']), ('engine', rvc['engine (18%)']),
    ('CBO/JCT, growth included', rvc['CBO/JCT 75% owners, high']), ('CBO/JCT, today\'s capital (proposed)', rvc['CBO/JCT 75% owners, low']),
    ('workers bear half', rvc['Fuest et al. 50% owners, low']), ('2017 market, low end', rvc['TCJA market, scaled, low']), ('no rise', rvc['no revaluation'])]]
D['bars49'].append({'l': '9.8% with 4.7\'s fix in place', 'v': d49_with47})
ikc = {r['label']: r for r in ik['cases'][0]['runs']}
D['bars410'] = [{'l': l, 'v': ikc[k]['debt']['dY35'], 'eng': k.startswith('engine')} for l, k in [
    ('Engine: 6.2% rising to 8.2%', 'engine: payouts 6.2% of GDP rising to 8.2% by Year 20'),
    ('Rising to 7.15%, the 2005-25 high (proposed)', 'payouts rise to the 2005-2025 high, 7.15% of GDP'),
    ('Conservative preset: 5.5% to 7.0%', 'conservative preset path, 5.5% to 7.0%'),
    ('Flat at 6.2%', 'payouts flat at 6.2% of GDP'),
    ('Return held at current law\'s 6.9%', "equity return held at current law's 6.92%")]]
ovc = ov['cases']['central']
D['bars411'] = [{'l': 'No effect (engine; recent causal studies)', 'v': 0, 'eng': True}] + [{'l': l, 'v': ovc[k]['dY35']} for l, k in [
    ('Sovereign-fund discount, upper bound', 'SWF discount, AMCF stake'),
    ('Worker votes: 23% discount, priced at enactment', 'Labor voice indicator, priced at enactment'),
    ('Worker votes: 23% discount, price only', 'Labor voice indicator, price only'),
    ('Worker votes: 23%, payouts fall too', 'Labor voice indicator, price and payouts'),
    ('Worker votes: 1.6% per point of votes', 'Labor voice linear, price only'),
    ('Same, payouts fall too', 'Labor voice linear, price and payouts'),
    ('Year-end prices shaded 5%', 'Year-end shading 5% from Year 1'),
    ('Pass-through appraisals one year late', 'Pass-through one-year appraisal lag')]]
D['outputRange411'] = [ovc['Codetermination productivity +2%, GDP']['dY35'], ovc['Labor productivity, GDP']['dY35']]
wdc = {r['label']: r for r in wd['runs'] if r['growthCase'] == 'central'}
D['bars412'] = [{'l': l, 'v': wdc[k].get('dY35', 0), 'eng': k.startswith('engine')} for l, k in [
    ('Nothing sold before 65', 'none withdrawn'), ('Half the engine\'s shares', 'half: 0.19, decaying'),
    ('Engine\'s shares, falling over time', 'engine: 0.375, decaying'), ('Engine\'s shares, no fall', '0.375, no decay'),
    ('1.5 times the engine\'s shares', '1.5x: 0.56, decaying'), ('Twice the engine\'s shares', 'double: 0.75, decaying'),
    ('Every adult grant sold, every year', 'every adult grant sold (0.78), no decay')]]
w_lo, w_hi = D['bars412'][0]['v'], D['bars412'][-1]['v']
D['tally'] += [
    {'id': 'f49', 'name': '4.9 Share values at repeal', 'sub': f'18% → 10%; {d49_with47:+.1f} with 4.7', 'status': 'Accepted', 'open': 0, 'v': rvc['CBO/JCT 75% owners, low']['dDebtY35']},
    {'id': 'f410', 'name': '4.10 Company payouts', 'sub': 'capped at the 2005-25 high', 'status': 'Accepted', 'open': 0, 'v': ikc['payouts rise to the 2005-2025 high, 7.15% of GDP']['debt']['dY35']},
    {'id': 'f411', 'name': '4.11 Values under trust ownership', 'sub': 'no change proposed', 'status': 'Accepted', 'open': 0, 'v': None},
    {'id': 'f412', 'name': '4.12 Grants citizens sell', 'sub': 'unsourced; range shown', 'status': 'Accepted', 'open': 0, 'lo': w_lo, 'hi': w_hi},
]
D['decide'] += [
    ['f49', '4.9 Share values at repeal', 'Accepted 12-04', f"+{rvc['CBO/JCT 75% owners, low']['dDebtY35']:.1f} ({d49_with47:+.1f} with 4.7)", 'Revaluation 18% → 10% (low 6.5%, high 15%), cited to the tax companies pay'],
    ['f410', '4.10 Company payouts', 'Accepted 12-04', f"+{ikc['payouts rise to the 2005-2025 high, 7.15% of GDP']['debt']['dY35']:.1f}", 'Payouts rise to 7.15% of GDP, not 8.2%; report cash against the tax given up in present value'],
    ['f411', '4.11 Values under trust ownership', 'Accepted 12-04', '0', 'No change; worker-vote discount kept as a downside case'],
    ['f412', '4.12 Grants citizens sell', 'Accepted 12-04', f'{w_lo:+.1f} to {w_hi:+.1f}', 'Source the withdrawal shares from lottery evidence by cash on hand'],
]
D['figs49'] = [['18% → 10%', 'proposed rise in share values when the corporate tax ends'], [f"+{rvc['CBO/JCT 75% owners, low']['dDebtY35']:.1f}", 'points of Year-35 debt alone'], [f'{d49_with47:+.1f}', 'points with 4.7\'s capital gains fix in place']]
D['figs410'] = [['8.2% → 7.15%', 'of GDP in company payouts by Year 20, model vs proposed'], [f"+{ikc['payouts rise to the 2005-2025 high, 7.15% of GDP']['debt']['dY35']:.1f}", 'points of Year-35 debt'], [f"{ikc['engine: payouts 6.2% of GDP rising to 8.2% by Year 20']['pv']['budgetConvention']['ratioCashToCorpTax']:.2f}", 'public cash from the stakes per dollar of corporate tax given up, Years 1-35']]
D['figs411'] = [['0', 'proposed change to the central case'], [f"+{ovc['Labor voice indicator, priced at enactment']['dY35']:.1f} to +{ovc['Labor voice linear, price and payouts']['dY35']:.1f}", 'points of Year-35 debt if worker votes lower values'], [f"+{ovc['Year-end shading 5%, priced into fund units too']['dY35']:.1f}", 'points at most from year-end and appraisal leakage']]
D['figs412'] = [['47.6%', 'of adults\' grants sold in Year 1 in the model, unsourced'], [f'{w_lo:+.1f} to {w_hi:+.1f}', 'points of Year-35 debt, selling nothing to selling everything'], ['All', 'of a small windfall spent within the year by households with little cash']]
D['items'] += [
  {'id': '4.9', 'sec': 'f49', 'prop': f"Set revaluationPct to 10% (CBO/JCT's 75% owner share applied to the tax companies pay on today's capital, 9.8%), with 6.5% and 15% as low and high cases, and cite the tax paid (10.9% of profits, 2018-2025) instead of the statutory 21%. Year-35 debt +{rvc['CBO/JCT 75% owners, low']['dDebtY35']:.1f} alone, {d49_with47:+.1f} with 4.7 in place; Year-30 grant $962 → $922.",
   'src': [{'t': 'BEA NIPA via FRED: federal corporate tax (B075RC1Q027SBEA), corporate profits (CPROFIT), Federal Reserve profits (N3093C0A144NBEA)', 'url': fred('B075RC1Q027SBEA'), 'note': 'Federal tax 10.9% of profits 2018-2025, 15.7% in 2014-2016'},
           {'t': 'Cronin, Lin, Power and Cooper (2013), Treasury OTA distribution methodology, National Tax Journal', 'url': 'https://home.treasury.gov/system/files/131/TP-5.pdf', 'note': '82% of the corporate tax on capital'},
           {'t': 'Gale and Thorpe (2024), corporate tax incidence and rent sharing, Tax Policy Center', 'url': 'https://www.brookings.edu/wp-content/uploads/2024/07/20240717_TPC_GaleThorpe_CorpRentSharing_FINAL.pdf', 'note': '80% on capital; reports CBO and JCT at 75% (not checked at source)'},
           {'t': 'Kennedy, Dobridge, Landefeld and Mortenson (2026 draft), who gained from the 2017 corporate tax cut', 'url': 'https://patrick-kennedy.github.io/files/KDLM_TCJA_2026.pdf', 'note': '60% of gains to owners'},
           {'t': 'Fuest, Peichl and Siegloch (2018), "Do Higher Corporate Taxes Reduce Wages?", AER', 'url': 'https://www.aeaweb.org/articles?id=10.1257/aer.20130570', 'note': 'Workers bear about half'},
           {'t': 'Blanchard, Collins, Jahan-Parvar, Pellet and Wilson (2018), PIIE Policy Brief 18-4', 'url': 'https://www.piie.com/publications/policy-briefs/why-has-stock-market-risen-so-much-us-presidential-election', 'note': 'Tax cut explains 2-6 points of the 2016-17 stock rise'},
           {'t': 'Wagner, Zeckhauser and Ziegler (2018), AEA Papers and Proceedings and JFE', 'url': 'https://www.aeaweb.org/conference/2018/preliminary/paper/rG7h7Q3y'},
           {'t': 'Script and output; 4.7 rerun at 9.8%', 'code': 'scripts/redteam-growth-tax-revaluation.mjs → scripts/output/redteam-growth-tax-revaluation.json; scripts/redteam-growth-tax-pricing.mjs'}]},
  {'id': '4.10', 'sec': 'f410', 'prop': f"Set payoutGdpMature to 0.0715, the 2005-2025 high (Year-35 debt +{ikc['payouts rise to the 2005-2025 high, 7.15% of GDP']['debt']['dY35']:.1f}, peak unchanged). Drop the Canonical §1.4 phrase that the worker trusts \"structurally demand cash payouts\". Report public cash against the corporate tax given up in present value, at the Treasury rate and at the equity return.",
   'src': [{'t': 'Fed Z.1 via FRED: nonfinancial corporate dividends (BOGZ1FA106121075Q) and net equity issuance (BOGZ1FU103164103Q), GDP', 'url': fred('BOGZ1FA106121075Q'), 'note': 'Payouts 5.39% of GDP on average 2005-2025, high 7.15% in 2023'},
           {'t': 'CBO budget projections, corporate income tax FY2026 (src/lib/cbo-baseline.js, Table 1-1)', 'code': 'src/lib/cbo-baseline.js', 'note': '1.27% of GDP'},
           {'t': 'Damodaran, implied equity risk premiums (histimpl.xls)', 'url': 'https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/implpr.html', 'note': 'Expected stock return averaged 8.1%, 2005-2025'},
           {'t': 'Lucas (2012), "Valuation of Government Policies and Projects", Annual Review of Financial Economics; Brookings slides 2015', 'url': 'https://www.brookings.edu/wp-content/uploads/2015/06/lucas-slides.pdf'},
           {'t': 'Arrow and Lind (1970), "Uncertainty and the Evaluation of Public Investment Decisions", AER', 'url': sch('Arrow Lind 1970 Uncertainty and the Evaluation of Public Investment Decisions')},
           {'t': 'Ginglinger, Megginson and Waxin (2011), employee board representation and payouts (project research note)', 'code': 'docs/a5-a6-research-2026-10-07.md §4'},
           {'t': 'Script and output', 'code': 'scripts/redteam-growth-tax-intake.mjs → scripts/output/redteam-growth-tax-intake.json'}]},
  {'id': '4.11', 'sec': 'f411', 'prop': f"No change to the central case: company values carry no discount for trust ownership. Record the worker-vote discount (Faleye, Mehrotra and Morck 2006) as a downside case, Year-35 debt +{ovc['Labor voice indicator, priced at enactment']['dY35']:.1f} to +{ovc['Labor voice linear, price and payouts']['dY35']:.1f}. Whether to carry it in published ranges is your call.",
   'src': [{'t': 'Jäger, Schoefer and Heining (2021), "Labor in the Boardroom", QJE', 'url': 'https://www.nber.org/papers/w26519', 'note': '2-8% more value added per worker, no change in profitability'},
           {'t': 'Bortolotti, Fotak and Megginson (2015), "The Sovereign Wealth Fund Discount", RFS', 'url': 'https://doi.org/10.1093/rfs/hhv036', 'note': 'Discount tied to board seats; none for Norway\'s fund'},
           {'t': 'Faleye, Mehrotra and Morck (2006), "When Labor Has a Voice in Corporate Governance", JFQA', 'url': 'https://www.nber.org/papers/w11254', 'note': 'US 1995-2001: values 16-23% lower where employees vote 5% or more'},
           {'t': 'Kim and Ouimet (2014), "Broad-Based Employee Stock Ownership", JF', 'url': 'https://ideas.repec.org/a/bla/jfinan/v69y2014i3p1273-1319.html'},
           {'t': 'Azar, Schmalz and Tecu (2018), JF; Dennis, Gerardi and Schenone (2022), JF; Lewellen and Lowry (2021), JFE', 'url': 'https://doi.org/10.1111/jofi.13176', 'note': 'Common ownership and prices, disputed'},
           {'t': 'Brown, Gredil and Kaplan (2019), "Do Private Equity Funds Manipulate Reported Returns?", JFE', 'url': 'https://www.nber.org/papers/w22493'},
           {'t': 'Script and output', 'code': 'scripts/redteam-growth-tax-ownership-value.mjs → scripts/output/redteam-growth-tax-ownership-value.json'}]},
  {'id': '4.12', 'sec': 'f412', 'prop': 'Replace AMCF_LIQ_BASE with a sourced schedule: the share of a small windfall spent within the year by liquid assets (Fagereng, Holm and Natvik 2021), mapped to income tenths by each tenth\'s liquid assets in the Survey of Consumer Finances, with the fall over time tied to units held. Until then, state the shares as an assumption with the range shown.',
   'src': [{'t': 'Fagereng, Holm and Natvik (2021), "MPC Heterogeneity and Household Balance Sheets", AEJ: Macroeconomics', 'url': 'https://www.aeaweb.org/doi/10.1257/mac.20190211', 'note': 'About 35% of a prize spent in the year on average; all of a small prize for low-liquidity winners'},
           {'t': 'Golosov, Graber, Mogstad and Novgorodsky (2024), QJE', 'url': 'https://www.nber.org/papers/w29000', 'note': 'US lottery winners: spending up about 60 cents per dollar of yearly unearned income'},
           {'t': 'Argento, Bryant and Sabelhaus (2013/2015), early withdrawals from retirement accounts', 'url': 'https://www.federalreserve.gov/pubs/feds/2013/201322/'},
           {'t': 'Goodman, Mortenson, Mackie and Schramm (2021), "Leakage from Retirement Savings Accounts", National Tax Journal', 'url': 'https://ideas.repec.org/a/ucp/nattax/doi10.1086-715819.html'},
           {'t': 'Engine and household withdrawal shares', 'code': 'src/lib/demographics.js AMCF_LIQ_BASE; src/lib/fiscal-engine.js:886'},
           {'t': 'Script and output', 'code': 'scripts/redteam-growth-tax-withdrawals.mjs → scripts/output/redteam-growth-tax-withdrawals.json'}]},
]
src = open('docs/handoffs/red-team/growth-tax-explainer.src.html').read()
assert src.count('/*__DATA__*/null') == 1
open('docs/handoffs/red-team/growth-tax-explainer.html', 'w').write(src.replace('/*__DATA__*/null', json.dumps(D, ensure_ascii=False)))
print('built', d44, d46, cg_lo, cg_hi, exc, scr, D['split'])
