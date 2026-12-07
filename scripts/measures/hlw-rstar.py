"""Holston-Laubach-Williams r* estimates for the macro core's world real rate (src/lib/macro/inputs.js).

Provenance: Federal Reserve Bank of New York, "Measuring the Natural Rate of Interest after COVID-19"
(Holston, Laubach and Williams, Staff Report 1063, June 2023), current-estimates spreadsheet from
https://www.newyorkfed.org/research/policy/rstar/ (one-sided estimates). Downloads the spreadsheet to
scripts/measures/data/, writes the quarterly r* columns to data/hlw_rstar.csv and prints the
statistics quoted in inputs.js. No randomness. Needs openpyxl.
Run: python3 scripts/measures/hlw-rstar.py
"""
import csv
import datetime
import statistics
import urllib.request

import openpyxl

URL = "https://www.newyorkfed.org/medialibrary/media/research/economists/williams/data/Holston_Laubach_Williams_current_estimates.xlsx"
XLSX = "scripts/measures/data/Holston_Laubach_Williams_current_estimates.xlsx"

req = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0"})
with urllib.request.urlopen(req, timeout=60) as r, open(XLSX, "wb") as f:
    f.write(r.read())

ws = openpyxl.load_workbook(XLSX, data_only=True)["HLW Estimates"]
vintage = ws.cell(3, 1).value
rows = [r for r in ws.iter_rows(min_row=7, values_only=True) if isinstance(r[0], datetime.datetime)]
num = lambda v: v if isinstance(v, (int, float)) else None
series = [(r[0].date(), num(r[10]), num(r[11]), num(r[12])) for r in rows]

with open("scripts/measures/data/hlw_rstar.csv", "w", newline="") as f:
    w = csv.writer(f)
    w.writerow([f"# HLW r* (percent), one-sided; {vintage}; fetched {datetime.date.today()} from the New York Fed"])
    w.writerow(["date", "us", "canada", "euro_area"])
    w.writerows(series)

def avg(sel):
    sub = [s for s in series if sel(s[0])]
    return [round(statistics.mean(s[k] for s in sub), 3) for k in (1, 2, 3)]

print(vintage)
print("2025Q3 [US, Canada, EA]:", avg(lambda d: d == datetime.date(2025, 7, 1)))
print("2015-2024 means:", avg(lambda d: 2015 <= d.year <= 2024))
print("last eight quarters:", [round(statistics.mean(s[k] for s in series[-8:]), 3) for k in (1, 2, 3)], series[-8][0], "to", series[-1][0])
