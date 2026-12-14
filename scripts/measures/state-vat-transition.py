"""
State sales tax -> federal VAT base: gain/loss and Canada-style transition payment sizing.

Run: python3 scripts/measures/state-vat-transition.py   (needs network, pdftotext; no randomness used, seed 42 set anyway)
Output: scripts/output/measures/state-vat-transition-2026-12-14.json

PROVENANCE (all retrieved 2026-12-14)
 - State+local general sales tax revenue, FY2024 (item T09, level 1 = state and local total), 50 states + DC:
   Census Annual Survey of State and Local Government Finances, public-use state-by-level file 24statetypepu.txt
   https://www2.census.gov/programs-surveys/gov-finances/tables/2024/2024_Individual_Unit_Files.zip
   (estimates with sampling CV; CV stored per state)
 - Business share of sales tax, FY2017: Phillips and Ibaid (EY for COST), 2019, Table 2
   https://www.cost.org/globalassets/cost/stri/studies-and-reports/1903-3073001_cost-ey-sales-tax-on-business-inputs-study_final-5-16.pdf
 - Personal consumption expenditures by state 2024, 2025: BEA SAPCE1 line 1
   https://apps.bea.gov/regional/zip/SAPCE.zip
 - Combined state+local sales tax rates, 2026: Tax Foundation https://taxfoundation.org/data/all/state/2026-sales-tax-rates/
 - SST full members (23, as of 2026-07-12): https://www.revenue.wi.gov/Pages/SSTP/Home.aspx
 - Federal VAT base: src/lib/fiscal-engine.js (constants asserted below)
 - Canada: Canada-Ontario MOA (ontario.ca), BC Budget and Fiscal Plan 2010/11 and 2011/12 (bcbudget.gov.bc.ca),
   Statistics Canada table 10-10-0017-01 (provincial "general taxes on goods and services"), GAO-08-566 for Atlantic.
"""
import csv, io, json, random, re, subprocess, sys, tempfile, zipfile, urllib.request
from datetime import date
from pathlib import Path

random.seed(42)
RETRIEVED = "2026-12-14"
ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "scripts/output/measures/state-vat-transition-2026-12-14.json"
TMP = Path(tempfile.mkdtemp(prefix="statevat-"))

def get(url, name):
    p = TMP / name
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    p.write_bytes(urllib.request.urlopen(req, timeout=180).read())
    return p

# ---------------- federal VAT base (from model code) ----------------
fe = (ROOT / "src/lib/fiscal-engine.js").read_text().splitlines()
def line_of(pat):
    for i, l in enumerate(fe, 1):
        if re.search(pat, l):
            return i, l
    raise SystemExit("model constant moved: " + pat)
ln_vb, l = line_of(r"^\s*vatBaseFrac:");           VAT_BASE_FRAC = float(re.search(r"vatBaseFrac:\s*([\d.]+)", l).group(1))
ln_pce, l = line_of(r"export const PCE_GDP_SHARE"); PCE_GDP = float(re.search(r"=\s*([\d.]+)", l).group(1))
ln_nh, l = line_of(r"export const NEW_HOMES_GDP");  NEW_HOMES = float(re.search(r"=\s*([\d.]+)", l).group(1))
ln_gdp, l = line_of(r"^\s*startingGdp:");           GDP_2025 = float(re.search(r"startingGdp:\s*([\d.e+]+)", l).group(1))
ln_ph, _ = line_of(r"const PCE_HEALTH_GDP");        # (3569.081 + 827.690) / 30861.292
ln_ph2, _ = line_of(r"supplement: PCE_HEALTH_GDP")
PCE_HEALTH_GDP = (3569.081 + 827.690) / 30861.292
PCE_HEALTH_2024 = 3327.162 + 773.159
PUBLIC_HEALTH_SUPPLEMENT = PCE_HEALTH_GDP * (PCE_HEALTH_2024 - 556.6 - 38.3) / PCE_HEALTH_2024
PUBLIC_HEALTH_CURRENT_LAW = PCE_HEALTH_GDP * (PCE_HEALTH_2024 - 556.6 - 1429.1 - 215.5) / PCE_HEALTH_2024
# healthSupplementOn default is true (src/lib/health.js:195) -> use the supplement value
base_gdp_exnew = VAT_BASE_FRAC - PUBLIC_HEALTH_SUPPLEMENT
BASE_SHARE_PCE = base_gdp_exnew / PCE_GDP   # state sales taxes fall on consumption, so new homes (investment) are left out
vat_base = dict(
    file="src/lib/fiscal-engine.js",
    lines={"vatBaseFrac": ln_vb, "PCE_GDP_SHARE": ln_pce, "NEW_HOMES_GDP": ln_nh, "publicHealthPce": f"{ln_ph}-{ln_ph2}, 480", "vatBase": 482, "startingGdp": ln_gdp},
    vatBaseFrac_of_gdp=VAT_BASE_FRAC, pce_share_of_gdp=PCE_GDP, public_health_zero_rated_gdp=PUBLIC_HEALTH_SUPPLEMENT,
    base_ex_new_homes_share_of_gdp=base_gdp_exnew, base_ex_new_homes_share_of_pce=BASE_SHARE_PCE,
    new_homes_share_of_gdp=NEW_HOMES, engine_vat_base_incl_new_homes_share_of_gdp=base_gdp_exnew + NEW_HOMES,
    health_supplement_on_default="src/lib/health.js:195",
    current_law_health_variant_base_share_of_pce=(VAT_BASE_FRAC - PUBLIC_HEALTH_CURRENT_LAW) / PCE_GDP,
    gdp_2025_used=GDP_2025, gdp_note="model FY2025 nominal GDP (CBO), fiscal-engine.js startingGdp")

# ---------------- Census T09 ----------------
z = get("https://www2.census.gov/programs-surveys/gov-finances/tables/2024/2024_Individual_Unit_Files.zip", "census.zip")
with zipfile.ZipFile(z) as zf:
    txt = zf.read("2024_Individual_Unit_Files/24statetypepu.txt").decode()
t09 = {}
for l in txt.splitlines():
    if l[2] == "1" and l[4:7] == "T09":
        t09[l[:2]] = (int(l[8:20]) * 1000, float(l[22:32]))
        
# ---------------- BEA SAPCE ----------------
z = get("https://apps.bea.gov/regional/zip/SAPCE.zip", "sapce.zip")
pce, names = {}, {}
with zipfile.ZipFile(z) as zf:
    rows = list(csv.DictReader(io.StringIO(zf.read("SAPCE1__ALL_AREAS_1997_2025.csv").decode("latin-1"))))
for r in rows:
    if r.get("LineCode") and r["LineCode"].strip() == "1" and r["GeoFIPS"].strip('" ')[2:] == "000" and r["GeoFIPS"].strip('" ') != "00000":
        f = r["GeoFIPS"].strip('" ')[:2]
        if int(f) > 56: continue
        pce[f] = (float(r["2024"]) * 1e6, float(r["2025"]) * 1e6); names[f] = r["GeoName"].strip()

# ---------------- COST business share ----------------
p = get("https://www.cost.org/globalassets/cost/stri/studies-and-reports/1903-3073001_cost-ey-sales-tax-on-business-inputs-study_final-5-16.pdf", "cost.pdf")
ct = subprocess.run(["pdftotext", "-layout", str(p), "-"], capture_output=True, text=True).stdout
ct = ct[ct.index("Table 2 \u2014 Business share"):]
biz = {}
for l in ct.splitlines()[:80]:
    m = re.match(r"\s*([A-Z][A-Za-z\. ]+?)\s+\$([\d,]+)\s+\$([\d,]+)\s+\$([\d,]+)\s+(\d+)%", l)
    if m and m.group(1) != "Total":
        biz[m.group(1).strip()] = int(m.group(5)) / 100
assert len(biz) == 46, len(biz)   # 45 states + DC

# ---------------- Tax Foundation rates ----------------
p = get("https://taxfoundation.org/data/all/state/2026-sales-tax-rates/", "tf.html")
rate = {}
for row in re.findall(r"<tr[^>]*>(.*?)</tr>", p.read_text(errors="ignore"), re.S):
    c = [re.sub(r"\s+", " ", re.sub("<[^>]+>", " ", x)).strip() for x in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", row, re.S)]
    if len(c) >= 7 and c[5].endswith("%") and c[1].endswith("%"):
        rate[re.sub(r"\s*\(.*\)|\d+$", "", c[0]).strip()] = (float(c[1].rstrip("%")) / 100, float(c[3].rstrip("%")) / 100, float(c[5].rstrip("%")) / 100)

SST = {"Arkansas","Georgia","Indiana","Iowa","Kansas","Kentucky","Michigan","Minnesota","Nebraska","Nevada","New Jersey","North Carolina","North Dakota","Ohio","Oklahoma","Rhode Island","South Dakota","Utah","Vermont","Washington","West Virginia","Wisconsin","Wyoming"}
assert len(SST) == 23

# ---------------- Canada ----------------
sc = get("https://www150.statcan.gc.ca/n1/tbl/csv/10100017-eng.zip", "sc.zip")
with zipfile.ZipFile(sc) as zf:
    scrows = list(csv.DictReader(io.StringIO(zf.read("10100017.csv").decode("utf-8-sig"))))
def rst(geo, yr):
    for r in scrows:
        if (r["GEO"] == geo and r["REF_DATE"] == str(yr) and r["Statement of operations and balance sheet"].startswith("General taxes on goods and services")
                and r["Display value"] == "Transactions and other economic flows"):
            return float(r["VALUE"]) * 1e6
ON_PRE, BC_PRE = rst("Ontario", 2009), rst("British Columbia", 2009)   # StatCan ref year 2009 = fiscal year ending Mar 2010, last full year before 1 Jul 2010
ON_PRE_ALT, BC_PRE_ALT = rst("Ontario", 2008), rst("British Columbia", 2008)
ON_PAY = {"1": 3000e6, "2": 1300e6}          # Canada-Ontario MOA: $3,000M at imposition (1 Jul 2010), $1,300M one year later, conditional on tax still in place
BC_PAY = {"-1 (FY2009/10)": 250e6, "0 (FY2010/11)": 769e6, "+1 (FY2011/12)": 580e6}   # BC Budget 2010/11 Table A6 & 2011/12 Table 1.7; sum 1,599M
ATL_PAY = {"1": 349e6, "2": 349e6, "3": 175e6, "4": 88e6}   # GAO-08-566 p.38 (Finance Canada schedule); sum 961M
canada = dict(
  atlantic=dict(total_cad=961e6, schedule_cad=ATL_PAY, source="GAO-08-566 p.38, https://www.govinfo.gov/content/pkg/GAOREPORTS-GAO-08-566/pdf/GAOREPORTS-GAO-08-566.pdf",
     verified="Total and four-year schedule verified (secondary source, US GAO). The 5%-of-revenue threshold is NOT verified: GAO says payments 'offset part of the losses' from a lower HST rate (8% vs RST above 12% in NL); Finance Canada pages unreachable from this environment. Atlantic pre-HST RST revenue not obtained, so no Atlantic payment/revenue ratio."),
  ontario=dict(total_cad=4300e6, schedule_cad=ON_PAY, pre_rst_fy2009_10_cad=ON_PRE, pre_rst_fy2008_09_cad=ON_PRE_ALT,
     ratio=4300e6/ON_PRE, ratio_alt_fy2008_09=4300e6/ON_PRE_ALT,
     source="Canada-Ontario MOA https://www.ontario.ca/document/ontarios-tax-system/memorandum-agreement-concerning-canada-ontario-comprehensive ; revenue: StatCan 10-10-0017-01 'General taxes on goods and services'"),
  bc=dict(total_cad=sum(BC_PAY.values()), schedule_cad=BC_PAY, pre_pst_fy2009_10_cad=BC_PRE, pre_pst_fy2008_09_cad=BC_PRE_ALT,
     ratio=sum(BC_PAY.values())/BC_PRE, ratio_alt_fy2008_09=sum(BC_PAY.values())/BC_PRE_ALT,
     source="BC Budget and Fiscal Plan 2010/11 (Table A6, $250/769/580M after Feb-2010 reprofiling from $750M in 2009/10) https://www.bcbudget.gov.bc.ca/2010/bfp/2010_Budget_Fiscal_Plan.pdf ; 2011/12 plan https://www.bcbudget.gov.bc.ca/2011/bfp/2011_Budget_Fiscal_Plan.pdf ; repayment: https://news.gov.bc.ca/releases/2012FIN0001-000017"))
ON_RATIO, BC_RATIO = canada["ontario"]["ratio"], canada["bc"]["ratio"]
ON_SHARES = {k: v / 4300e6 for k, v in ON_PAY.items()}
BC_TOT = sum(BC_PAY.values()); BC_SHARES = {k: v / BC_TOT for k, v in BC_PAY.items()}
ATL_SHARES = {k: v / 961e6 for k, v in ATL_PAY.items()}

# ---------------- per state ----------------
FIPS = {v: k for k, v in names.items()}
no_tax = {"Alaska", "Delaware", "Montana", "New Hampshire", "Oregon"}
states = {}
for nm, f in FIPS.items():
    if nm in no_tax or f == "00" or nm not in biz or nm not in rate:  # DC: not in Tax Foundation table, left out
        continue
    rev24, cv = t09[f]
    p24, p25 = pce[f]
    rev25 = rev24 * p25 / p24                       # 2025 dollars: FY2024 revenue grown by the state's nominal PCE growth 2024->25
    bshare = biz[nm]
    st, loc, comb = rate[nm]
    base = BASE_SHARE_PCE * p25
    at_current = comb * base
    loss_inputs = bshare * rev25
    states[nm] = dict(fips=f, sst_full_member=nm in SST, is_state=nm != "District of Columbia",
        sales_tax_rev_fy2024=rev24, census_cv_pct=cv, sales_tax_rev_2025d=rev25, pce_2024=p24, pce_2025=p25,
        combined_rate_2026=comb, state_rate=st, avg_local_rate=loc, effective_rate_on_pce=rev25 / p25,
        business_input_share_fy2017=bshare, business_input_loss_2025d=loss_inputs,
        federal_base_2025d=base, revenue_at_current_rate_on_federal_base=at_current,
        gain_loss_at_current_rate=at_current - rev25, gain_loss_pct_of_rev=(at_current - rev25) / rev25,
        revenue_neutral_rate_on_federal_base=rev25 / base,
        a_atlantic_full_loss_total=loss_inputs, a_atlantic_5pct_threshold_total=max(0.0, loss_inputs - 0.05 * rev25),
        b_ontario_total=ON_RATIO * rev25, c_bc_total=BC_RATIO * rev25)
assert sum(1 for s in states.values() if s["is_state"]) == 45

def totals(sel, label):
    S = [s for n, s in states.items() if sel(n, s)]
    d = dict(n_states=len(S), sales_tax_rev_2025d=sum(s["sales_tax_rev_2025d"] for s in S),
             business_input_loss_2025d=sum(s["business_input_loss_2025d"] for s in S),
             gain_loss_at_current_rate=sum(s["gain_loss_at_current_rate"] for s in S),
             n_gain=sum(s["gain_loss_at_current_rate"] > 0 for s in S), n_lose=sum(s["gain_loss_at_current_rate"] <= 0 for s in S),
             pce_2025=sum(s["pce_2025"] for s in S))
    designs = {}
    for key, tot, shares in [("a_atlantic_full_loss", "a_atlantic_full_loss_total", ATL_SHARES), ("a_atlantic_5pct_threshold_UNVERIFIED", "a_atlantic_5pct_threshold_total", ATL_SHARES),
                             ("b_ontario_ratio", "b_ontario_total", ON_SHARES), ("c_bc_ratio", "c_bc_total", BC_SHARES)]:
        T = sum(s[tot] for s in S)
        designs[key] = dict(total=T, pct_gdp_2025=100 * T / GDP_2025,
                            by_year={k: dict(amount=T * v, pct_gdp_2025=100 * T * v / GDP_2025) for k, v in shares.items()})
    d["designs"] = designs
    return d

res = dict(
  meta=dict(script="scripts/measures/state-vat-transition.py", retrieved=RETRIEVED, seed=42, dollars="2025 nominal dollars; revenue FY2024 grown by state PCE growth 2024-25",
     gdp_2025=GDP_2025, covers="45 sales-tax states; DC excluded (not in the Tax Foundation rate table)"),
  federal_vat_base=vat_base, canada=canada,
  sources={
    "census_T09": "https://www2.census.gov/programs-surveys/gov-finances/tables/2024/2024_Individual_Unit_Files.zip (24statetypepu.txt, item T09, level 1)",
    "bea_sapce": "https://apps.bea.gov/regional/zip/SAPCE.zip (SAPCE1 line 1)",
    "cost_ey": "https://www.cost.org/globalassets/cost/stri/studies-and-reports/1903-3073001_cost-ey-sales-tax-on-business-inputs-study_final-5-16.pdf (Table 2, FY2017)",
    "tax_foundation_rates": "https://taxfoundation.org/data/all/state/2026-sales-tax-rates/",
    "sst_members": "https://www.revenue.wi.gov/Pages/SSTP/Home.aspx",
    "statcan": "https://www150.statcan.gc.ca/n1/tbl/csv/10100017-eng.zip",
    "ontario_moa": canada["ontario"]["source"], "bc": canada["bc"]["source"], "atlantic": canada["atlantic"]["source"]},
  totals_45_states=totals(lambda n, s: s["is_state"], "all"),
  totals_sst_23=totals(lambda n, s: s["sst_full_member"], "sst"),
    states=states,
  design_notes="Repayment on repeal within five years (BC repaid its $1.6B over five years, interest waived) is a design feature, not modeled. Year index = payment year counted from the year the state starts levying on the federal base (BC: -1 = fiscal year before launch).",
  assumptions=["National federal-base share of PCE assumed to hold in every state.",
               "COST FY2017 business-input shares applied to FY2024 revenue.",
               "State rate applied to the pre-VAT price on the federal base; new homes (3.9% of GDP in the engine base) excluded because state sales tax is applied to PCE.",
               "Combined statutory rate x federal base overstates revenue where the statutory rate is not the effective rate on a narrow base; see effective_rate_on_pce."])
OUT.write_text(json.dumps(res, indent=1, default=float))
print(json.dumps({k: res[k] for k in ["federal_vat_base"]}, indent=1)[:1500])
for k in ["totals_45_states", "totals_sst_23"]:
    t = res[k]; print(k, t["n_states"], round(t["sales_tax_rev_2025d"]/1e9,1), round(t["business_input_loss_2025d"]/1e9,1), t["n_gain"], t["n_lose"], round(t["gain_loss_at_current_rate"]/1e9,1))
    for dk, dv in t["designs"].items(): print("  ", dk, round(dv["total"]/1e9,1), round(dv["pct_gdp_2025"],3), {y: round(v["amount"]/1e9,1) for y, v in dv["by_year"].items()})
print("ratios", ON_RATIO, BC_RATIO, canada["ontario"]["ratio_alt_fy2008_09"], canada["bc"]["ratio_alt_fy2008_09"])
