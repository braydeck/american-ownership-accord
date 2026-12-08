"""Market-access threshold for the shock draws (scripts/measures/run-draws.mjs).

Provenance: Bank of England, "A millennium of macroeconomic data for the UK", downloaded by
`node scripts/measures/fetch-sources.mjs --market-access` into scripts/measures/data/ (URL, date and
SHA-256 in data/market-access-sources.json; the workbook itself is not committed). Sheet "A1. Headline
series", UK public sector debt "as a % of nominal GDP": measure 1 (using GB+Ireland GDP before 1920)
and measure 2 (GB funded debt and GB GDP before 1817), calendar year-end par values, 1700-2016.
The threshold is the highest value of measure 1 on record. It is gross public debt at par, a broader
concept than the engine's debt held by the public [S for the figure; U for using it as the line past
which a path is treated as having lost market access].
Writes scripts/measures/data/boe-uk-debt-gdp.csv and scripts/measures/data/market-access.json.
No randomness. Needs openpyxl.
Run: python3 scripts/measures/market-access.py
"""
import csv
import json

import openpyxl

D = "scripts/measures/data/"
wb = openpyxl.load_workbook(D + "boe-millennium-v3.1.xlsx", read_only=True, data_only=True)
rows = list(wb["A1. Headline series"].iter_rows(values_only=True))
units = rows[5]
COL1, COL2 = 73, 74
assert "measure 1" in str(units[COL1]) and "measure 2" in str(units[COL2]), "A1 layout changed"
series = [(int(r[0]), r[COL1], r[COL2]) for r in rows[7:] if isinstance(r[0], (int, float)) and isinstance(r[COL1], (int, float))]
with open(D + "boe-uk-debt-gdp.csv", "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["year", "ukPublicDebtPctGdpMeasure1", "ukPublicDebtPctGdpMeasure2"])
    w.writerows(series)
peak = max(series, key=lambda s: s[1])
peak2 = max(series, key=lambda s: s[2] if isinstance(s[2], (int, float)) else -1)
pre1900 = max((s for s in series if s[0] < 1900), key=lambda s: s[1])
out = {
    "thresholdPctGdp": round(peak[1], 2), "year": peak[0], "measure": "measure 1",
    "measure2Peak": {"pctGdp": round(peak2[2], 2), "year": peak2[0]},
    "peakBefore1900Measure1": {"pctGdp": round(pre1900[1], 2), "year": pre1900[0]},
    "source": "Bank of England, A millennium of macroeconomic data for the UK, sheet A1. Headline series, UK public sector debt as a % of nominal GDP",
    "version": "3.1 (the workbook carries a sheet named \"Corrections to V3.1\")" if "Corrections to V3.1" in wb.sheetnames else None, "years": [series[0][0], series[-1][0]],
}
with open(D + "market-access.json", "w") as f:
    json.dump(out, f, indent=2)
print(json.dumps(out, indent=2))
