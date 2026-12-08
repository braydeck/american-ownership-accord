"""US annual history 1950-2025 for the shock draws (BUILD-BRIEF piece 4, src/lib/macro/shocks.js).

Provenance (downloaded by `node scripts/measures/fetch-sources.mjs --shocks` into
scripts/measures/data/; URLs, dates and SHA-256 in data/shock-sources.json):
  - Real GDP growth, calendar year: BEA NIPA Table 1.1.6 real GDP (FRED GDPCA).
  - Inflation, calendar year: BEA NIPA Table 1.1.9 GDP implicit price deflator (FRED A191RD3A086NBEA),
    the price concept of the engine's inflation path (priceLevel deflates GDP; the CBO world rate
    nets out CBO's GDP price inflation).
  - Effective real interest rate on federal debt held by the public, fiscal year: OMB Historical
    Tables (Budget FY2027) Table 3.1 net interest in FY t over Table 7.1 debt held by the public at
    the end of FY t-1 (the transition quarter for FY1977), less GDP-deflator inflation over the same
    fiscal year (average of FY t's four quarters of FRED GDPDEF over the average of the four before;
    fiscal years end in June through 1976 and in September from 1977). Paired with calendar year t.
  - Valuation innovations: residuals of an AR(1) with a constant on ln Tobin's q for nonfinancial
    corporations, year-end, Fed Z.1 B.103 (FRED NCBEILQ027S, BCNSDODNS, BOGZ1FL105013865A,
    BOGZ1FL105012665A, BOGZ1FL105012265A, NCBICBA027N; already in data/, fetched by the default run of
    fetch-sources.mjs), OLS 1950-2025; the Z.1-implied real total return (adding net dividends,
    BOGZ1FA106121075Q, less net issuance, NCBCEBQ027S) is kept for validation.
  - Real equity total return, calendar year: Damodaran, histretSP.xls, sheet "Returns by year",
    column "S&P 500 (includes dividends)", deflated by the GDP deflator: (1 + R) / (1 + inflation) - 1.
    Damodaran's own real return (CPI-deflated, sheet "Nominal vs Real Data") is kept as a check.
Writes scripts/measures/data/shock-history.csv and src/lib/macro/shock-history.js (generated; do not
edit by hand). No randomness. Needs openpyxl and xlrd.
Run: python3 scripts/measures/shock-history.py
"""
import csv
import math
import json
import statistics

import openpyxl
import xlrd

D = "scripts/measures/data/"
YEARS = range(1950, 2026)


def fred(sid):
    with open(D + sid + ".csv") as f:
        rows = [l for l in f.read().splitlines() if l and not l.startswith("#")][1:]
    return {r.split(",")[0]: float(r.split(",")[1]) for r in rows if r.split(",")[1] not in ("", ".")}


gdpc = {int(k[:4]): v for k, v in fred("GDPCA").items()}
defl = {int(k[:4]): v for k, v in fred("A191RD3A086NBEA").items()}
defq = {(int(k[:4]), (int(k[5:7]) - 1) // 3 + 1): v for k, v in fred("GDPDEF").items()}


def quarters_back(y, q, n):
    out = []
    for _ in range(n):
        out.append((y, q))
        y, q = (y, q - 1) if q > 1 else (y - 1, 4)
    return out


def fy_inflation(t):
    last = (t, 2) if t <= 1976 else (t, 3)  # last quarter of FY t
    qs = quarters_back(*last, 8)
    cur, prev = qs[:4], qs[4:]
    return statistics.mean(defq[q] for q in cur) / statistics.mean(defq[q] for q in prev) - 1



# Table 3.1: header row has fiscal-year labels; first "Net interest" row is in millions of dollars.
t31 = list(openpyxl.load_workbook(D + "hist03z1_fy2027.xlsx", data_only=True).active.iter_rows(values_only=True))
hdr = [str(h).strip() if h is not None else "" for h in t31[1]]
ni_row = next(r for r in t31 if r[0] and str(r[0]).strip() == "Net interest")
net_interest = {hdr[j]: ni_row[j] for j in range(1, len(hdr)) if isinstance(ni_row[j], (int, float))}
assert str(t31[2][0]).startswith("In millions"), "Table 3.1 layout changed"
# Table 7.1: column 3 is debt held by the public, total, $M, end of fiscal year.
t71 = list(openpyxl.load_workbook(D + "hist07z1_fy2027.xlsx", data_only=True).active.iter_rows(values_only=True))
assert "Held by the Publi" in str(t71[2][3]), "Table 7.1 layout changed"
debt_pub = {str(r[0]).strip(): r[3] for r in t71 if r[0] is not None and isinstance(r[3], (int, float))}

wb = xlrd.open_workbook(D + "histretSP.xls")
sh = wb.sheet_by_name("Returns by year")
hrow = next(i for i in range(sh.nrows) if sh.cell_value(i, 0) == "Year")
assert "S&P 500 (includes dividends)" in str(sh.cell_value(hrow, 1)), "histretSP layout changed"
sp = {int(sh.cell_value(i, 0)): sh.cell_value(i, 1) for i in range(hrow + 1, sh.nrows)
      if isinstance(sh.cell_value(i, 0), float) and isinstance(sh.cell_value(i, 1), float)}
nr = wb.sheet_by_name("Nominal vs Real Data")
assert "Real" in str(nr.cell_value(0, 5))
sp_real_cpi = {int(nr.cell_value(i, 0)): nr.cell_value(i, 5) for i in range(1, nr.nrows) if isinstance(nr.cell_value(i, 0), float) and isinstance(nr.cell_value(i, 5), float)}
upd = sh.cell_value(0, 1)
damodaran_updated = xlrd.xldate.xldate_as_datetime(upd, wb.datemode).date().isoformat() if isinstance(upd, float) else str(upd)

rows = []
for t in YEARS:
    g = gdpc[t] / gdpc[t - 1] - 1
    infl = defl[t] / defl[t - 1] - 1
    lag = "TQ" if t == 1977 else str(t - 1)
    nominal = net_interest[str(t)] / debt_pub[lag]
    fy_pi = fy_inflation(t)
    rows.append({
        "year": t, "realGdpGrowth": g, "realRateFederal": nominal - fy_pi, "realEquityReturn": (1 + sp[t]) / (1 + infl) - 1,
        "inflation": infl,
        "netInterest_M": net_interest[str(t)], "debtHeldByPublicLagged_M": debt_pub[lag], "nominalRateFederal": nominal,
        "inflationFiscalYear": fy_pi, "nominalEquityReturn": sp[t], "realEquityReturnCpiDamodaran": sp_real_cpi.get(t),
    })

# Tobin's q for nonfinancial corporations, year-end, the construction of the core's q0 (inputs.js
# NFC_TOBIN_Q_2015_2025): Z.1 B.103 equities at market value (NCBEILQ027S) plus debt securities and
# loans (BCNSDODNS), both Q4, over the replacement cost of nonfinancial assets (structures, equipment
# and IP at current cost BOGZ1FL105013865A, residential structures BOGZ1FL105012665A and equipment
# BOGZ1FL105012265A, inventories NCBICBA027N; land excluded), 1945-2025.
q4v = lambda sid: {int(k[:4]): v for k, v in fred(sid).items() if k[5:7] == "10"}
ann = lambda sid: {int(k[:4]): v for k, v in fred(sid).items()}
eq_q4, debt_q4 = q4v("NCBEILQ027S"), q4v("BCNSDODNS")
rc_parts = [ann(x) for x in ("BOGZ1FL105013865A", "BOGZ1FL105012665A", "BOGZ1FL105012265A", "NCBICBA027N")]
q_years = sorted(y for y in eq_q4 if y in debt_q4 and all(y in r for r in rc_parts))
tobin_q = {y: (eq_q4[y] + debt_q4[y]) / sum(r[y] for r in rc_parts) for y in q_years}
assert q_years[0] <= 1949, "Z.1 q does not reach 1949"


def ar1(t0, t1):
    ys = [math.log(tobin_q[t]) for t in range(t0, t1 + 1)]
    xs = [math.log(tobin_q[t - 1]) for t in range(t0, t1 + 1)]
    n, mx, my = len(xs), statistics.mean(xs), statistics.mean(ys)
    sxx = sum((x - mx) ** 2 for x in xs)
    rho = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx
    c = my - rho * mx
    res = [y - c - rho * x for x, y in zip(xs, ys)]
    s2 = sum(e * e for e in res) / (n - 2)
    return {"rho": rho, "rhoSe": math.sqrt(s2 / sxx), "const": c, "constSe": math.sqrt(s2 * (1 / n + mx * mx / sxx)),
            "residSd": math.sqrt(s2), "n": n, "sample": [t0, t1], "residuals": dict(zip(range(t0, t1 + 1), res))}


AR = ar1(1950, 2025)       # sample = the shock-history years, so every year has an innovation
AR_1951 = ar1(1951, 2025)  # check
# Z.1-implied real total return on nonfinancial corporate equity: (E_t + payouts_t) / E_{t-1}, deflated
# by the GDP deflator; payouts = net dividends (BOGZ1FA106121075Q) less net equity issuance
# (NCBCEBQ027S), annual averages of quarterly SAAR flows ($M), or the single annual figure where Z.1
# has no quarterly data (early years).
def qavg(sid):
    by = {}
    for k, v in fred(sid).items():
        by.setdefault(int(k[:4]), []).append(v)
    # Before quarterly data begin, Z.1 reports one annual figure (in Q4); both are annual rates.
    return {y: statistics.mean(v) for y, v in by.items() if len(v) in (1, 4)}
div, iss = qavg("BOGZ1FA106121075Q"), qavg("NCBCEBQ027S")
for r in rows:
    t = r["year"]
    r["tobinQ"] = tobin_q[t]
    r["valuationInnovation"] = AR["residuals"][t]
    r["z1RealEquityReturn"] = (eq_q4[t] + div[t] - iss[t]) / eq_q4[t - 1] / (1 + r["inflation"]) - 1

with open(D + "shock-history.csv", "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
    w.writeheader()
    w.writerows(rows)

KEYS = ["realGdpGrowth", "realRateFederal", "realEquityReturn", "inflation", "valuationInnovation"]
js = [
    "// GENERATED by scripts/measures/shock-history.py from the files in scripts/measures/data/ (sources,",
    "// URLs and SHA-256 in data/shock-sources.json). Do not edit by hand. US calendar years 1950-2025:",
    "//   realGdpGrowth: BEA real GDP (FRED GDPCA) [S]",
    "//   realRateFederal: OMB Historical Tables FY2027, Table 3.1 net interest in FY t / Table 7.1 debt held by",
    "//     the public at the end of FY t-1, less fiscal-year GDP-deflator inflation (FRED GDPDEF) [S/D]",
    f"//   realEquityReturn: Damodaran histretSP.xls (updated {damodaran_updated}), S&P 500 including dividends,",
    "//     deflated by the GDP deflator [S/D]",
    "//   inflation: BEA GDP implicit price deflator (FRED A191RD3A086NBEA) [S]",
    "//   valuationInnovation: residual of an AR(1) with a constant on ln q, Fed Z.1 nonfinancial-corporate Tobin's q",
    "//     at year-end (market value of equities plus debt securities and loans over replacement cost), OLS 1950-2025 [D]",
    "// Z1_EQUITY_CHECK: Z.1 q and the Z.1-implied real total return on nonfinancial equity, validation only [D].",
    "export const SHOCK_HISTORY_YEARS = [" + ", ".join(str(r["year"]) for r in rows) + "];",
    "export const SHOCK_HISTORY = {",
]
for k in KEYS:
    js.append(f"  {k}: [" + ", ".join(repr(round(r[k], 10)) for r in rows) + "],")
js.append("};")
fmt = lambda a: {k: (round(v, 10) if isinstance(v, float) else v) for k, v in a.items() if k != "residuals"}
js.append("export const Q_AR1 = " + json.dumps(fmt(AR)) + ";")
js.append("export const Q_AR1_1951 = " + json.dumps(fmt(AR_1951)) + ";")
js.append("export const Z1_EQUITY_CHECK = {")
js.append("  tobinQ: [" + ", ".join(repr(round(r["tobinQ"], 10)) for r in rows) + "],")
js.append("  realReturn: [" + ", ".join(repr(round(r["z1RealEquityReturn"], 10)) for r in rows) + "],")
js.append("};")
with open("src/lib/macro/shock-history.js", "w") as f:
    f.write("\n".join(js) + "\n")

summary = {k: {"mean": statistics.mean(r[k] for r in rows), "sd": statistics.stdev(r[k] for r in rows)} for k in KEYS}
summary["damodaranUpdated"] = damodaran_updated
summary["qAr1"] = fmt(AR)
summary["qAr1_1951_2025"] = fmt(AR_1951)
summary["tobinQ"] = {"first": q_years[0], "mean1950_2025": statistics.mean(tobin_q[t] for t in YEARS), "min": min(tobin_q[t] for t in YEARS), "max": max(tobin_q[t] for t in YEARS)}
z1 = [r["z1RealEquityReturn"] for r in rows]
summary["z1RealEquityReturn"] = {"mean": statistics.mean(z1), "sd": statistics.stdev(z1)}
summary["years"] = [rows[0]["year"], rows[-1]["year"]]
print(json.dumps(summary, indent=2))
