"""Mortgage rate and remaining term per SCF 2025 household, for amortizing mortgages in the household
measures (scripts/measures/lib/household-measures.mjs; U30 fix, 2026-12-10).

Source: Federal Reserve Board, 2025 Survey of Consumer Finances, full public data set (Stata),
https://www.federalreserve.gov/econres/files/scf2025s.zip, codebook
https://www.federalreserve.gov/econres/files/codebk2025.txt. Variables for the primary residence's
first, second and third mortgages or land contracts (#1, #2, #3; all in the public data set):
  X805 / X905 / X1005  amount still owed ($)
  X802 / X902 / X1002  year the loan was obtained or last modified or refinanced
  X806 / X906 / X1006  number of years agreed when taken out or refinanced (-1 no set number,
                       -7 unable to calculate from the number of payments)
  X816 / X916 / X1016  current annual interest rate, percent x 100 (-1 no interest)
Survey year 2025: remaining years = X806 - (2025 - X802), at least 1. Loans with no set term, an
unusable term or no reported rate are not amortized [D]. Home-equity lines (part of the extract's
MRTHEL) carry no term in the SCF and are not amortized [D].
Rows are matched to the summary extract (SCFP2025.csv, the order of data/scf2025-households.csv) on
Y1 (household and implicate). Output per extract row: [share of MRTHEL in amortizing loans (at most 1),
balance-weighted rate, balance-weighted remaining years] (zeros when none).
Run: python3 -I scripts/measures/scf-mortgage-terms.py [--offline]
Writes scripts/measures/data/scf-mortgage-terms.json. No randomness.
"""
import csv, datetime as dt, hashlib, io, json, os, pathlib, sys, urllib.request, zipfile
import pandas as pd

ROOT = pathlib.Path(__file__).resolve().parents[2]
RAW = ROOT / 'scripts/measures/data/scf-full'
URL = 'https://www.federalreserve.gov/econres/files/scf2025s.zip'
ZIP = RAW / 'scf2025s.zip'
EXTRACT = ROOT / 'docs/lvt-research/data/2026-12-04/scf2025/SCFP2025.csv'
RAW.mkdir(parents=True, exist_ok=True)
if '--offline' not in sys.argv or not ZIP.exists():
    req = urllib.request.Request(URL, headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(req, timeout=300) as r:
        ZIP.write_bytes(r.read())
blob = ZIP.read_bytes()
LOANS = [('x805', 'x802', 'x806', 'x816'), ('x905', 'x902', 'x906', 'x916'), ('x1005', 'x1002', 'x1006', 'x1016')]
cols = ['y1'] + [c for l in LOANS for c in l]
with zipfile.ZipFile(io.BytesIO(blob)) as z:
    name = next(n for n in z.namelist() if n.lower().endswith('.dta'))
    with z.open(name) as f:
        full = pd.read_stata(io.BytesIO(f.read()), columns=cols, convert_categoricals=False)
full = full.set_index(full.y1.astype(int))
SURVEY_YEAR = 2025
out, stats = [], {'rows': 0, 'withMortgage': 0, 'amortizingBalance': 0.0, 'mrthelMatched': 0.0, 'noTerm': 0}
rates, terms, wts = [], [], []
for r in csv.DictReader(open(EXTRACT)):
    stats['rows'] += 1
    f = full.loc[int(r['Y1'])]
    bal = wr = wn = 0.0
    for owed, yr, years, rate in LOANS:
        B = float(f[owed])
        if B <= 0:
            continue
        n, y, i = float(f[years]), float(f[yr]), float(f[rate])
        if n <= 0 or y <= 0 or i < -1:
            stats['noTerm'] += 1
            continue
        rem = max(1.0, n - (SURVEY_YEAR - y))
        rr = 0.0 if i == -1 else i / 100 / 100
        bal += B; wr += B * rr; wn += B * rem
    if float(r['MRTHEL']) > 0:
        stats['withMortgage'] += 1
    stats['amortizingBalance'] += bal * float(r['WGT']); stats['mrthelMatched'] += float(r['MRTHEL']) * float(r['WGT'])
    m = float(r['MRTHEL'])
    out.append([round(min(1.0, bal / m), 4) if bal and m > 0 else 0, round(wr / bal, 5) if bal else 0, round(wn / bal, 2) if bal else 0])
    if bal:
        rates.append(wr / bal); terms.append(wn / bal); wts.append(float(r['WGT']) * bal)
wq = lambda xs, q: (lambda s: next(x for x, c in zip([a for a, _ in s], pd.Series([w for _, w in s]).cumsum() / sum(w for _, w in s)) if c >= q))(sorted(zip(xs, wts)))
res = {
    'fetched': dt.date.today().isoformat(), 'url': URL, 'codebook': 'https://www.federalreserve.gov/econres/files/codebk2025.txt',
    'zip': {'bytes': len(blob), 'sha256': hashlib.sha256(blob).hexdigest()},
    'fields': ['share of MRTHEL in amortizing first/second/third mortgages (at most 1)', 'balance-weighted annual rate', 'balance-weighted remaining years'],
    'summary': {'extractRows': stats['rows'], 'loansWithoutUsableTerm': stats['noTerm'],
                'amortizingShareOfMrthel': round(stats['amortizingBalance'] / stats['mrthelMatched'], 4),
                'rateP25P50P75': [round(wq(rates, q), 4) for q in (0.25, 0.5, 0.75)], 'remainingYearsP25P50P75': [round(wq(terms, q), 1) for q in (0.25, 0.5, 0.75)]},
    'rows': out,
}
(ROOT / 'scripts/measures/data/scf-mortgage-terms.json').write_text(json.dumps(res) + '\n')
print(json.dumps(res['summary'], indent=1))
