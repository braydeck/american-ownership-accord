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
  - Ex-US real equity total return in USD (the AMCF diversified pool, a developed ex-US equity index;
    downloaded by `fetch-sources.mjs --exus`, log in data/exus-sources.json), deflated by the US GDP
    deflator:
      1950-2020: Jorda-Schularick-Taylor Macrohistory Database Release 6 (JSTdatasetR6.xlsx): eq_tr
        (local-currency equity total return) converted to USD with xrusd (local currency per USD),
        (1 + eq_tr_t) x xrusd_{t-1} / xrusd_t - 1, weighted by each country's prior-year nominal GDP in
        USD (gdp x the unit in the GDP headings of JST_documentationR6.pdf / xrusd). The 15 non-US
        countries with eq_tr: AUS BEL CHE DEU DNK ESP FIN FRA GBR ITA JPN NLD NOR PRT SWE. JST R6 has
        no eq_tr for Canada or Ireland in 1950-2020, so neither is in the index. Germany is left out of
        the 1950 weights only: JST's DEU xrusd falls from 6.05 (1949) to 4.20 (1950), which does not
        match the official 1949 devaluation path (3.33 to 4.20 DM per USD), so it is treated as a
        data artifact (it would add 32 points of FX gain to Germany's 1950 return).
      2021-2025: Kenneth French Data Library, Developed ex US 3 Factors (Developed_ex_US_3_Factors_CSV.zip),
        "Annual Factors: January-December", market return = Mkt-RF + RF (USD, %).
    The 1991-2020 overlap of the French and JST nominal returns is reported as a check.
  - Ex-US dividend yield (the deterministic cash yield on the pool): Damodaran, Dividend fundamentals
    by industry, January 2026 (updated 2026-01-05), divfundEurope.xls, divfundJapan.xls, divfundRest.xls
    (Australia, NZ and Canada), sheet "Indusry/Industry Averages", total-market row ("Grand Total" in
    Europe, "Total Market" elsewhere), columns "Total Dividends (US $ millions)" and "Market Cap
    (US $ millions)": yield = sum of dividends / sum of market caps, which weights each region's
    "Dividend Yield" by its market cap.
  - Emerging markets in the pool (Brayden's 2026-12-11 ruling: all shares outside the US, developed and
    emerging, at market weights; downloaded by `fetch-sources.mjs --exus-emerging`, log in
    data/exus-emerging-sources.json):
      Weight: FTSE Russell factsheets, data as at 30 November 2026. The emerging set is the countries in
        the FTSE Emerging Index's Country/Market Breakdown (ftse-emerging-AWALLE.pdf); their Net MCap
        (USDm) in the FTSE Global All Cap Index's Country/Market Breakdown (ftse-global-all-cap-GEISLMS.pdf,
        large, mid and small cap) over the Global All Cap total less USA. FTSE classes Korea, Hong Kong,
        Singapore, Israel, Poland and Greece as developed, so they sit in the developed share.
      Yield: Damodaran, Dividend fundamentals by industry, Emerging Markets, January 2026 (divfundemerg.xls),
        same sheet and columns as the developed files. One industry row is internally inconsistent: "Coal &
        Related Energy" reports Total Dividends of $809,857M on a Market Cap of $416,250M (dividends of
        195% of market cap) beside its own "Dividend Yield" of 2.59%; the dividend total is a data error
        that lifts the emerging total-market yield from about 2.6% to 4.48%. Any industry row whose
        dividends exceed its market cap takes Damodaran's own "Dividend Yield" x market cap instead. The
        uncorrected total-market yield and the FTSE Emerging factsheet's dividend yield are kept as checks.
      Pool yield: developed yield x (1 - emerging weight) + emerging yield x emerging weight.
Writes scripts/measures/data/shock-history.csv and src/lib/macro/shock-history.js (generated; do not
edit by hand). No randomness. Needs openpyxl, xlrd and pdftotext (poppler).
Run: python3 scripts/measures/shock-history.py
"""
import csv
import math
import json
import statistics

import io
import re
import subprocess
import zipfile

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

# Ex-US equity (see the docstring). JST GDP units from the documentation's GDP headings.
JST_GDP_UNIT = {**{k: 1e6 for k in "AUS BEL FIN IRL NLD NOR PRT ESP SWE CHE".split()},
                **{k: 1e9 for k in "CAN DNK FRA DEU ITA GBR".split()}, "JPN": 1e12}
jws = openpyxl.load_workbook(D + "JSTdatasetR6.xlsx", read_only=True, data_only=True).active
jrows = list(jws.iter_rows(values_only=True))
jc = {h: i for i, h in enumerate(jrows[0])}
jst = {}
for r in jrows[1:]:
    if r[jc["iso"]] != "USA":
        jst[(r[jc["iso"]], int(r[jc["year"]]))] = {k: r[jc[k]] for k in ("eq_tr", "xrusd", "gdp")}
jst_isos = sorted({k[0] for k in jst})
num = lambda v: isinstance(v, (int, float))


def jst_usd_return(t):
    parts = []
    for c in jst_isos:
        a, b = jst.get((c, t - 1)), jst.get((c, t))
        if c == "DEU" and t == 1950:
            continue  # xrusd data artifact, see the docstring
        if a and b and all(num(x) for x in (b["eq_tr"], a["xrusd"], b["xrusd"], a["gdp"])):
            parts.append((c, (1 + b["eq_tr"]) * a["xrusd"] / b["xrusd"] - 1, a["gdp"] * JST_GDP_UNIT[c] / a["xrusd"]))
    w = sum(p[2] for p in parts)
    return sum(p[1] * p[2] for p in parts) / w, [p[0] for p in parts]


with zipfile.ZipFile(D + "Developed_ex_US_3_Factors_CSV.zip") as z:
    ftxt = z.read(z.namelist()[0]).decode("latin-1").splitlines()
fstart = next(i for i, l in enumerate(ftxt) if "Annual Factors" in l)
fhdr = [h.strip() for h in ftxt[fstart + 1].split(",")]
assert fhdr[1:] == ["Mkt-RF", "SMB", "HML", "RF"], "French file layout changed"
french = {}
for l in ftxt[fstart + 2:]:
    f = [x.strip() for x in l.split(",")]
    if len(f) < 5 or not f[0].isdigit():
        break
    french[int(f[0])] = (float(f[1]) + float(f[4])) / 100
french_built = next((l.strip() for l in ftxt[:3] if "created" in l), "")

jst_nom, jst_cty = {}, {}
for t in range(1950, 2021):
    jst_nom[t], jst_cty[t] = jst_usd_return(t)
for r in rows:
    t = r["year"]
    nom_x = jst_nom[t] if t <= 2020 else french[t]
    r["exUsNominalEquityReturnUsd"] = nom_x
    r["exUsRealEquityReturn"] = (1 + nom_x) / (1 + r["inflation"]) - 1
overlap = list(range(1991, 2021))
corr = lambda a, b: statistics.correlation(a, b)
exus_check = {
    "overlap": [overlap[0], overlap[-1]],
    "corrNominal": corr([jst_nom[t] for t in overlap], [french[t] for t in overlap]),
    "meanJst": statistics.mean(jst_nom[t] for t in overlap), "meanFrench": statistics.mean(french[t] for t in overlap),
    "sdJst": statistics.stdev(jst_nom[t] for t in overlap), "sdFrench": statistics.stdev(french[t] for t in overlap),
    "countriesPerYear": [min(len(v) for v in jst_cty.values()), max(len(v) for v in jst_cty.values())],
    "frenchFile": french_built,
}


def damodaran_total(name):
    b = xlrd.open_workbook(D + name)
    sh = next(b.sheet_by_name(n) for n in b.sheet_names() if "Averages" in n)
    hr = next(i for i in range(sh.nrows) if sh.cell_value(i, 0) == "Industry Name")
    cols = [str(sh.cell_value(hr, j)) for j in range(sh.ncols)]
    di, ci = cols.index("Total Dividends (US $ millions)"), cols.index("Market Cap (US $ millions)")
    tr = next(i for i in range(hr + 1, sh.nrows) if str(sh.cell_value(i, 0)).strip() in ("Grand Total", "Total Market"))
    upd = sh.cell_value(0, 1)
    return {"dividends": sh.cell_value(tr, di), "marketCap": sh.cell_value(tr, ci), "row": str(sh.cell_value(tr, 0)).strip(),
            "updated": xlrd.xldate.xldate_as_datetime(upd, b.datemode).date().isoformat() if isinstance(upd, float) else str(upd)}


div_regions = {k: damodaran_total(f"divfund{k}.xls") for k in ("Europe", "Japan", "Rest")}
EXUS_YIELD = sum(v["dividends"] for v in div_regions.values()) / sum(v["marketCap"] for v in div_regions.values())


def ftse_countries(name):
    txt = subprocess.run(["pdftotext", "-layout", D + name, "-"], capture_output=True, text=True, check=True).stdout
    lines = txt.splitlines()
    start = next(i for i, ln in enumerate(lines) if ln.strip() == "Country/Market Breakdown")
    row = re.compile(r"^\s*([A-Z][A-Za-z .]+?)\s+(\d+)\s+([\d,]+)\s+([\d.]+)\s*$")
    out, total = {}, None
    for ln in lines[start + 2:]:
        m = row.match(ln)
        if not m:
            continue
        if m.group(1) == "Totals":
            total = int(m.group(3).replace(",", ""))
            break
        out[m.group(1)] = int(m.group(3).replace(",", ""))
    assert total is not None and abs(sum(out.values()) - total) <= len(out), (name, sum(out.values()), total)
    as_at = re.search(r"Data as at: (\d+ \w+ \d{4})", txt).group(1)
    dy = re.search(r"Dividend Yield %\s+([\d.]+)", txt)
    return out, total, as_at, float(dy.group(1)) / 100 if dy else None


em_list, _, _, em_ftse_yield = ftse_countries("ftse-emerging-AWALLE.pdf")
all_cap, all_cap_total, all_cap_as_at, _ = ftse_countries("ftse-global-all-cap-GEISLMS.pdf")
missing = [c for c in em_list if c not in all_cap]
assert not missing, missing
em_all_cap = sum(all_cap[c] for c in em_list)
ex_us_all_cap = all_cap_total - all_cap["USA"]
EXUS_EMERGING_WEIGHT = em_all_cap / ex_us_all_cap


def damodaran_emerging(name):
    b = xlrd.open_workbook(D + name)
    sh = next(b.sheet_by_name(n) for n in b.sheet_names() if "Averages" in n)
    hr = next(i for i in range(sh.nrows) if sh.cell_value(i, 0) == "Industry Name")
    cols = [str(sh.cell_value(hr, j)) for j in range(sh.ncols)]
    di, ci, yi = cols.index("Total Dividends (US $ millions)"), cols.index("Market Cap (US $ millions)"), cols.index("Dividend Yield")
    div = cap = 0.0
    fixed = []
    for i in range(hr + 1, sh.nrows):
        n = str(sh.cell_value(i, 0)).strip()
        if not n or n.startswith("Total"):
            continue
        d, c = sh.cell_value(i, di), sh.cell_value(i, ci)
        if not (isinstance(d, float) and isinstance(c, float)):
            continue
        if d > c:
            fixed.append({"industry": n, "dividendsReported": d, "marketCap": c, "dividendYieldColumn": sh.cell_value(i, yi)})
            d = sh.cell_value(i, yi) * c
        div += d
        cap += c
    tr = next(i for i in range(hr + 1, sh.nrows) if str(sh.cell_value(i, 0)).strip() == "Total Market")
    assert abs(cap - sh.cell_value(tr, ci)) < 1, (cap, sh.cell_value(tr, ci))
    return div / cap, sh.cell_value(tr, di) / sh.cell_value(tr, ci), fixed


EMERGING_YIELD, emerging_yield_uncorrected, emerging_fixed_rows = damodaran_emerging("divfundemerg.xls")
EXUS_POOL_YIELD = EXUS_YIELD * (1 - EXUS_EMERGING_WEIGHT) + EMERGING_YIELD * EXUS_EMERGING_WEIGHT
exus_emerging_check = {
    "ftseAsAt": all_cap_as_at, "emergingCountries": len(em_list), "emergingAllCapUsdM": em_all_cap, "exUsAllCapUsdM": ex_us_all_cap,
    "emergingYieldUncorrected": emerging_yield_uncorrected, "emergingYieldFtseFactsheet": em_ftse_yield,
    "correctedRows": [r["industry"] for r in emerging_fixed_rows],
}

with open(D + "shock-history.csv", "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
    w.writeheader()
    w.writerows(rows)

KEYS = ["realGdpGrowth", "realRateFederal", "realEquityReturn", "inflation", "valuationInnovation", "exUsRealEquityReturn"]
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
    "//   exUsRealEquityReturn: developed ex-US equity total return in USD, deflated by the US GDP deflator: JST",
    "//     Macrohistory R6 eq_tr in USD (xrusd), prior-year USD-GDP weights, 15 countries, 1950-2020 (Germany out of",
    "//     the 1950 weights); French Developed ex US Mkt-RF + RF, 2021-2025 [S/D]",
    "// Z1_EQUITY_CHECK: Z.1 q and the Z.1-implied real total return on nonfinancial equity, validation only [D].",
    "// EXUS_DIVIDEND_YIELD: Damodaran January 2026 divfund Europe/Japan/Rest, total dividends over market cap [S/D].",
    "// EXUS_EMERGING_WEIGHT: FTSE Global All Cap Net MCap of the FTSE Emerging Index's countries over the Global All",
    f"//   Cap total less USA, as at {all_cap_as_at} [S/D].",
    "// EMERGING_DIVIDEND_YIELD: Damodaran January 2026 divfundemerg industry rows, total dividends over market cap, with",
    "//   rows whose dividends exceed market cap taking Damodaran's own Dividend Yield x market cap [S/D].",
    "// EXUS_POOL_DIVIDEND_YIELD: developed and emerging yields blended by EXUS_EMERGING_WEIGHT [D].",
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
js.append("export const EXUS_DIVIDEND_YIELD = " + repr(round(EXUS_YIELD, 10)) + ";")
js.append("export const EXUS_EMERGING_WEIGHT = " + repr(round(EXUS_EMERGING_WEIGHT, 10)) + ";")
js.append("export const EMERGING_DIVIDEND_YIELD = " + repr(round(EMERGING_YIELD, 10)) + ";")
js.append("export const EXUS_POOL_DIVIDEND_YIELD = " + repr(round(EXUS_POOL_YIELD, 10)) + ";")
js.append("export const EXUS_EMERGING_CHECK = " + json.dumps({k: (round(v, 10) if isinstance(v, float) else v) for k, v in exus_emerging_check.items()}) + ";")
js.append("export const EXUS_CHECK = " + json.dumps({k: (round(v, 10) if isinstance(v, float) else v) for k, v in exus_check.items()}) + ";")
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
summary["exUs"] = {**exus_check, "dividendYield": EXUS_YIELD, "regions": div_regions,
    "corrWithSp": corr([r["exUsRealEquityReturn"] for r in rows], [r["realEquityReturn"] for r in rows]),
    "corrWithValuationInnovation": corr([r["exUsRealEquityReturn"] for r in rows], [r["valuationInnovation"] for r in rows]),
    "emerging": {"weight": EXUS_EMERGING_WEIGHT, "dividendYield": EMERGING_YIELD, "poolDividendYield": EXUS_POOL_YIELD,
                 **exus_emerging_check, "correctedRows": emerging_fixed_rows},
    "lag1": corr([r["exUsRealEquityReturn"] for r in rows][1:], [r["exUsRealEquityReturn"] for r in rows][:-1])}
print(json.dumps(summary, indent=2))
