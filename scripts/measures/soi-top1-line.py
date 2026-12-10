"""Top-1% AGI line for the tax search (scripts/measures/optimize.mjs), from IRS SOI's published
percentile threshold, replacing the Pareto interpolation in the engine's brackets (DECISIONS.md,
2026-12-10: mechanical fix).

Source: IRS Statistics of Income, Individual Income Tax Rates and Tax Shares, Table 4.1, "All
Individual Returns Excluding Dependents: Number of Returns, Shares of Adjusted Gross Income (AGI)
and Total Income Tax, AGI Floor on Percentiles in Current and Constant Dollars, and Average Tax
Rates, by Selected Descending Cumulative Percentiles of Returns Based on Income Size Using the
Definition of AGI for Each Year", tax years 2001-2022 (Publication 1304, October 2024), the latest
year published: https://www.irs.gov/pub/irs-soi/22in41ts.xls
(listed at https://www.irs.gov/statistics/soi-tax-stats-individual-income-tax-rates-and-tax-shares).
Row "Adjusted gross income floor on percentiles (current whole dollars)", column "Top 1 percent".

Scaled to FY2025 by AGI per return, as the SOI bracket rows are (scripts/measures/soi-brackets.py):
nominal GDP per adult, x (startingGdp, FY2025 nominal GDP from CBO, $30.36T / CY2022 nominal GDP, BEA
via FRED GDPA, scripts/measures/data/GDPA.csv) / (adult 18+ resident population at FY2025's midpoint,
April 1, 2025, 3/4 of the way from July 2024 to July 2025, over July 1, 2022; Census Vintage 2025
national estimates, scripts/measures/data/nc-est2025-agesex-res.csv) [D].
The xls is downloaded to scripts/measures/data/top-end/ (size and SHA-256 recorded).
Run: python3 scripts/measures/soi-top1-line.py [--offline]
Writes scripts/measures/data/soi-top1-line.json. No randomness.
"""
import csv, datetime as dt, hashlib, json, pathlib, sys, urllib.request
import pandas as pd

ROOT = pathlib.Path(__file__).resolve().parents[2]
URL = 'https://www.irs.gov/pub/irs-soi/22in41ts.xls'
XLS = ROOT / 'scripts/measures/data/top-end/22in41ts.xls'
STARTING_GDP = 30.36e12  # fiscal-engine.js BASE_PARAMS.startingGdp (FY2025, CBO)
if '--offline' not in sys.argv or not XLS.exists():
    req = urllib.request.Request(URL, headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(req, timeout=120) as r:
        XLS.write_bytes(r.read())
blob = XLS.read_bytes()
x = pd.read_excel(XLS, header=None)
cols = [str(c).replace('\n', ' ').strip() for c in x.iloc[3].tolist()]
j = cols.index('Top 1 percent')
start = next(i for i in range(len(x)) if str(x.iloc[i, 0]).startswith('Adjusted gross income floor on percentiles (current'))
rows = {}
for i in range(start + 1, start + 40):
    k = str(x.iloc[i, 0]).strip()
    if not k.isdigit():
        break
    rows[int(k)] = float(x.iloc[i, j])
year = max(rows)
gdp = {int(r[0][:4]): float(r[1]) * 1e9 for r in csv.reader(l for l in open(ROOT / 'scripts/measures/data/GDPA.csv') if l[:1].isdigit())}
POP = ROOT / 'scripts/measures/data/nc-est2025-agesex-res.csv'
adults = {y: sum(int(r[f'POPESTIMATE{y}']) for r in csv.DictReader(open(POP)) if r['SEX'] == '0' and 18 <= int(r['AGE']) <= 100)
          for y in (year, 2024, 2025)}
adults_fy2025 = adults[2024] + 0.75 * (adults[2025] - adults[2024])
gdp_scale = STARTING_GDP / gdp[year]
growth = adults_fy2025 / adults[year]
scale = gdp_scale / growth
out = {
    'fetched': dt.date.today().isoformat(), 'url': URL, 'xls': {'bytes': len(blob), 'sha256': hashlib.sha256(blob).hexdigest()},
    'source': 'IRS SOI Table 4.1 (Publication 1304, October 2024), AGI floor on percentiles, current dollars, top 1 percent, all returns excluding dependents',
    'taxYear': year, 'top1AgiFloor': round(rows[year]), 'recentYears': {k: round(v) for k, v in rows.items() if k >= year - 4},
    'scaling': {'method': 'AGI per return: nominal GDP per adult (18+), CY of the tax year to FY2025 (engine startingGdp; Census adults at FY2025 midpoint)',
                'nominalGdpTaxYear': gdp[year], 'startingGdpFy2025': STARTING_GDP, 'gdpFactor': round(gdp_scale, 6),
                'adults': {'taxYearJuly': adults[year], 'july2024': adults[2024], 'july2025': adults[2025], 'fy2025Midpoint': round(adults_fy2025), 'growth': round(growth, 6),
                           'source': 'https://www2.census.gov/programs-surveys/popest/datasets/2020-2025/national/asrh/nc-est2025-agesex-res.csv'},
                'factor': round(scale, 6)},
    'top1LineFy2025': round(rows[year] * scale, -2),
}
(ROOT / 'scripts/measures/data/soi-top1-line.json').write_text(json.dumps(out, indent=2) + '\n')
print(json.dumps(out, indent=2))
