"""Damodaran's implied US equity risk premium for the macro core's user cost (src/lib/macro/inputs.js).

Provenance: Aswath Damodaran, NYU Stern, "Implied ERP by month" spreadsheet (ERPbymonth.xlsx) from
https://pages.stern.nyu.edu/~adamodar/ (start-of-month estimates; column "ERP (T12m)", the implied
premium over the 10-year Treasury on trailing 12-month cash flows). Downloads the spreadsheet to
scripts/measures/data/, writes the monthly series to data/damodaran_erp.csv and prints the values
quoted in inputs.js. No randomness. Needs openpyxl.
Run: python3 scripts/measures/damodaran-erp.py
"""
import csv
import datetime
import statistics
import urllib.request

import openpyxl

URL = "https://pages.stern.nyu.edu/~adamodar/pc/implprem/ERPbymonth.xlsx"
XLSX = "scripts/measures/data/Damodaran_ERPbymonth.xlsx"

req = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0"})
with urllib.request.urlopen(req, timeout=60) as r, open(XLSX, "wb") as f:
    f.write(r.read())

ws = openpyxl.load_workbook(XLSX, data_only=True)["Historical ERP"]
header = [c.value for c in ws[1]]
col_bond, col_erp = header.index("T.Bond Rate"), header.index("ERP (T12m)")


def num(v):
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, str) and v.strip().endswith("%"):
        return float(v.strip().rstrip("%").replace(",", ".")) / 100
    return None


def date(v):
    if isinstance(v, datetime.datetime):
        return v.date()
    if isinstance(v, str):  # one row is stored as text, e.g. "1-Sep-24"
        return datetime.datetime.strptime(v, "%d-%b-%y").date()
    return None


series = [(date(r[0]), num(r[col_bond]), num(r[col_erp])) for r in ws.iter_rows(min_row=2, values_only=True) if date(r[0])]

with open("scripts/measures/data/damodaran_erp.csv", "w", newline="") as f:
    w = csv.writer(f)
    w.writerow([f"# Damodaran implied US ERP (T12m), start of month; fetched {datetime.date.today()} from pages.stern.nyu.edu/~adamodar"])
    w.writerow(["date", "treasury_10y", "erp_t12m"])
    w.writerows(series)

at = {d: e for d, _, e in series}
print("2025-10-01 (start of FY2026, engine Year 1):", at[datetime.date(2025, 10, 1)])
print("latest:", series[-1])
print("mean 2015-2025 start-of-month:", round(statistics.mean(e for d, _, e in series if 2015 <= d.year <= 2025 and e is not None), 4))
