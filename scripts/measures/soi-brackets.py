"""Income brackets for the macro core's income tax on a stated year (DECISIONS.md 2026-12-10, model
gap: the engine's brackets.js BRACKETS total $13.55T of AGI over 175.1M filers, round figures
entered as "IRS SOI + Census, 2024 estimates" with no table behind them).

Source: IRS Statistics of Income, Table 1.1, "All Returns: Selected Income and Tax Items, by Size and
Accumulated Size of Adjusted Gross Income, Tax Year 2023 (Filing Year 2024)", the latest year
published: https://www.irs.gov/pub/irs-soi/23in11si.xls (number of returns; adjusted gross income
less deficit, $ thousands). TY2023: 160,602,107 returns, AGI $15.286T.

Put on the engine's FY2025 base: AGI totals x startingGdp (FY2025, CBO, $30.36T) / CY2023 nominal GDP
(BEA via FRED GDPA, data/GDPA.csv), as the engine's other dollar inputs are; return counts grown with
the adult (18+) resident population from July 1, 2023 (the tax year's midpoint) to April 1, 2025 (FY2025's
midpoint, 3/4 of the way from July 2024 to July 2025), Census Vintage 2025 national estimates by single
year of age, https://www2.census.gov/programs-surveys/popest/datasets/2020-2025/national/asrh/nc-est2025-agesex-res.csv
(data/nc-est2025-agesex-res.csv); so income per return grows by nominal GDP per adult [D]. The engine's
15 rows keep their bounds, now read as FY2025 dollars ($10K, ..., $15M+): each FY2025 bound is a TY2023
income of bound / (GDP factor / adult growth), and
the returns and AGI above it are interpolated inside the SOI size class that contains it with a
Pareto tail fitted to the class's returns at its two bounds (the open $10M+ class: Pareto fitted to
its mean), the class's AGI split in the same proportion and rescaled to the class total [D]. Returns
with no AGI (2.18M, AGI -$0.144T) join the first row with zero AGI [D].
Run: python3 -I scripts/measures/soi-brackets.py
Writes src/lib/macro/soi-brackets.json. No randomness.
"""
import csv, datetime as dt, hashlib, json, math, pathlib, urllib.request, sys
import pandas as pd

ROOT = pathlib.Path(__file__).resolve().parents[2]
URL = 'https://www.irs.gov/pub/irs-soi/23in11si.xls'
POP_URL = 'https://www2.census.gov/programs-surveys/popest/datasets/2020-2025/national/asrh/nc-est2025-agesex-res.csv'
POP = ROOT / 'scripts/measures/data/nc-est2025-agesex-res.csv'
XLS = ROOT / 'scripts/measures/data/top-end/23in11si.xls'
STARTING_GDP = 30.36e12
if '--offline' not in sys.argv or not XLS.exists():
    req = urllib.request.Request(URL, headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(req, timeout=120) as r:
        XLS.write_bytes(r.read())
blob = XLS.read_bytes()
x = pd.read_excel(XLS, header=None)
LOWER = {'No adjusted gross income': None, '$1 under $5,000': 1, '$5,000 under $10,000': 5e3, '$10,000 under $15,000': 10e3,
         '$15,000 under $20,000': 15e3, '$20,000 under $25,000': 20e3, '$25,000 under $30,000': 25e3, '$30,000 under $40,000': 30e3,
         '$40,000 under $50,000': 40e3, '$50,000 under $75,000': 50e3, '$75,000 under $100,000': 75e3, '$100,000 under $200,000': 100e3,
         '$200,000 under $500,000': 200e3, '$500,000 under $1,000,000': 500e3, '$1,000,000 under $1,500,000': 1e6,
         '$1,500,000 under $2,000,000': 1.5e6, '$2,000,000 under $5,000,000': 2e6, '$5,000,000 under $10,000,000': 5e6, '$10,000,000 or more': 10e6}
classes, noagi = [], None
for i in range(9, 29):
    label = str(x.iloc[i, 0]).strip()
    if label not in LOWER:
        continue
    n, agi = float(x.iloc[i, 1]), float(x.iloc[i, 3]) * 1e3
    if LOWER[label] is None:
        noagi = (n, agi)
    else:
        classes.append([LOWER[label], n, agi])
total_returns, total_agi = float(x.iloc[9, 1]), float(x.iloc[9, 3]) * 1e3
for j, c in enumerate(classes):
    c.append(classes[j + 1][0] if j + 1 < len(classes) else math.inf)
gdp = {int(r[0][:4]): float(r[1]) * 1e9 for r in csv.reader(l for l in open(ROOT / 'scripts/measures/data/GDPA.csv') if l[:1].isdigit())}
factor = STARTING_GDP / gdp[2023]
if '--offline' not in sys.argv or not POP.exists():
    req = urllib.request.Request(POP_URL, headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(req, timeout=120) as r:
        POP.write_bytes(r.read())
pop_blob = POP.read_bytes()
adults = {y: sum(int(r[f'POPESTIMATE{y}']) for r in csv.DictReader(open(POP)) if r['SEX'] == '0' and 18 <= int(r['AGE']) <= 100)
          for y in (2023, 2024, 2025)}
adults_fy2025 = adults[2024] + 0.75 * (adults[2025] - adults[2024])
growth = adults_fy2025 / adults[2023]
per_return = factor / growth

def above(t):
    """Returns and AGI of TY2023 returns with AGI at or above t (t >= $1)."""
    n_tot = a_tot = 0.0
    for lo, n, agi, hi in classes:
        if t <= lo:
            n_tot += n; a_tot += agi; continue
        if t >= hi:
            continue
        if hi == math.inf:
            alpha = (agi / n) / (agi / n - lo)
            nf = (t / lo) ** -alpha
            af = (t / lo) ** (1 - alpha)
        else:
            n_hi = sum(c[1] for c in classes if c[0] >= hi)
            Na = n + n_hi
            alpha = math.log(Na / n_hi) / math.log(hi / lo)
            N = lambda s: Na * (s / lo) ** -alpha
            nf = (N(t) - N(hi)) / n
            A = (lambda s: math.log(s)) if abs(alpha - 1) < 1e-9 else (lambda s: s ** (1 - alpha) / (1 - alpha))
            af = (A(hi) - A(t)) / (A(hi) - A(lo))
        n_tot += n * nf; a_tot += agi * af
    return n_tot, a_tot

BOUNDS = [0, 10e3, 15e3, 25e3, 40e3, 55e3, 75e3, 100e3, 150e3, 200e3, 500e3, 1e6, 2e6, 5e6, 15e6, math.inf]
cum = [above(max(1.0, b / per_return)) if b < math.inf else (0.0, 0.0) for b in BOUNDS]
rows = []
for i in range(15):
    n = cum[i][0] - cum[i + 1][0]; a = cum[i][1] - cum[i + 1][1]
    if i == 0:
        n += noagi[0]
    rows.append({'bounds': [BOUNDS[i], None if BOUNDS[i + 1] == math.inf else BOUNDS[i + 1]], 'filers': round(n * growth), 'agi': round(a * factor)})
out = {
    'generated': 'scripts/measures/soi-brackets.py', 'fetched': dt.date.today().isoformat(), 'url': URL,
    'xls': {'bytes': len(blob), 'sha256': hashlib.sha256(blob).hexdigest()},
    'source': 'IRS SOI Table 1.1, all returns by size of AGI, tax year 2023 (filing year 2024)',
    'taxYear': 2023, 'returnsTotal': total_returns, 'agiTotal': total_agi, 'noAgiReturns': noagi[0], 'noAgiAgi': noagi[1],
    'dollarYear': 'FY2025 (engine Year 0)', 'returnYear': 'FY2025 (TY2023 returns grown by adult population)', 'scaling': {'nominalGdpTaxYear': gdp[2023], 'startingGdpFy2025': STARTING_GDP, 'factor': round(factor, 6),
                'adults': {'url': POP_URL, 'sha256': hashlib.sha256(pop_blob).hexdigest(), 'july2023': adults[2023], 'july2024': adults[2024], 'july2025': adults[2025],
                           'fy2025Midpoint': round(adults_fy2025), 'growth': round(growth, 6)}, 'perReturnFactor': round(per_return, 6)},
    'refGdp': STARTING_GDP, 'rows': rows,
    'totals': {'filers': sum(r['filers'] for r in rows), 'agiFy2025': sum(r['agi'] for r in rows)},
}
(ROOT / 'src/lib/macro/soi-brackets.json').write_text(json.dumps(out, indent=1) + '\n')
print(json.dumps({k: out[k] for k in ('scaling', 'totals')}, indent=1))
for r in rows: print(r)
