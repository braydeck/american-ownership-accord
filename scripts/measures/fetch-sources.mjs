// Downloads the FRED series behind the macro core's sourced inputs (src/lib/macro/*.js) into
// scripts/measures/data/<id>.csv, and prints the summary statistics the code comments quote.
// Provenance: FRED (Federal Reserve Bank of St. Louis), fredgraph.csv endpoint, fetched on the
// date printed. Underlying publishers: BEA Fixed Assets and NIPA, Federal Reserve Z.1, BEA
// international accounts, Penn World Table 10.01. No randomness.
// Run: node scripts/measures/fetch-sources.mjs
//
// `--shocks` fetches only the sources for the shock history (BUILD-BRIEF piece 4,
// src/lib/macro/shocks.js) and leaves the files above untouched: FRED real GDP and GDP price
// indexes, OMB Historical Tables 3.1 (net interest) and 7.1 (debt held by the public) from the
// FY2027 Budget, and Damodaran's historical returns (histretSP.xls). Each download's URL, date,
// size and SHA-256 go to data/shock-sources.json. scripts/measures/shock-history.py parses them.
// Run: node scripts/measures/fetch-sources.mjs --shocks
import { writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const SHOCK_FRED = {
  GDPCA: 'BEA NIPA 1.1.6: real GDP, annual (chained $B)',
  A191RD3A086NBEA: 'BEA NIPA 1.1.9: GDP implicit price deflator, annual (2017=100)',
  GDPDEF: 'BEA NIPA 1.1.9: GDP implicit price deflator, quarterly, seasonally adjusted (2017=100)',
};
const SHOCK_FILES = {
  'hist03z1_fy2027.xlsx': { url: 'https://www.whitehouse.gov/wp-content/uploads/2026/04/hist03z1_fy2027.xlsx',
    label: 'OMB, Budget of the U.S. Government FY2027, Historical Tables, Table 3.1: outlays by superfunction and function (net interest), $M, fiscal years 1940-2031' },
  'hist07z1_fy2027.xlsx': { url: 'https://www.whitehouse.gov/wp-content/uploads/2026/04/hist07z1_fy2027.xlsx',
    label: 'OMB, Budget of the U.S. Government FY2027, Historical Tables, Table 7.1: federal debt at the end of year (held by the public), $M, fiscal years 1940-2031' },
  'histretSP.xls': { url: 'https://pages.stern.nyu.edu/~adamodar/pc/datasets/histretSP.xls',
    label: 'Aswath Damodaran (NYU Stern), Historical Returns on Stocks, Bonds and Bills: 1928-2025, sheet "Returns by year", S&P 500 (includes dividends)' },
};

// `--exus` fetches the ex-US equity sources for the AMCF diversified pool (a developed ex-US equity
// index): the Jorda-Schularick-Taylor Macrohistory Database Release 6 and its documentation (GDP
// units), Kenneth French's Developed ex US 3 Factors file, and Damodaran's January 2026 regional
// dividend files (Europe, Japan, Australia/NZ/Canada). Log: data/exus-sources.json.
// Run: node scripts/measures/fetch-sources.mjs --exus
const EXUS_FILES = {
  'JSTdatasetR6.xlsx': { url: 'https://www.macrohistory.net/app/download/9834512569/JSTdatasetR6.xlsx',
    label: 'Jorda, Schularick and Taylor, Macrohistory Database, Release 6 (1870-2020): eq_tr, xrusd, gdp' },
  'JST_documentationR6.pdf': { url: 'https://www.macrohistory.net/app/download/9834516169/JST_documentationR6.pdf',
    label: 'JST Macrohistory Database R6 documentation: per-country GDP units (section headings "GDP (...)")' },
  'Developed_ex_US_3_Factors_CSV.zip': { url: 'https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/Developed_ex_US_3_Factors_CSV.zip',
    label: 'Kenneth R. French Data Library, Developed ex US 3 Factors, annual Mkt-RF and RF (USD, %)' },
  'divfundEurope.xls': { url: 'https://pages.stern.nyu.edu/~adamodar/pc/datasets/divfundEurope.xls',
    label: 'Damodaran, Dividend fundamentals by industry, Europe, updated 2026-01-05' },
  'divfundJapan.xls': { url: 'https://pages.stern.nyu.edu/~adamodar/pc/datasets/divfundJapan.xls',
    label: 'Damodaran, Dividend fundamentals by industry, Japan, updated 2026-01-05' },
  'divfundRest.xls': { url: 'https://pages.stern.nyu.edu/~adamodar/pc/datasets/divfundRest.xls',
    label: 'Damodaran, Dividend fundamentals by industry, Australia, NZ and Canada, updated 2026-01-05' },
};
// `--exus-emerging` fetches the sources that add emerging markets to the AMCF diversified pool
// (Brayden's 2026-12-11 ruling: all shares outside the US, developed and emerging, at market
// weights): Damodaran's January 2026 emerging-markets dividend file and two FTSE Russell
// factsheets, the Global All Cap Index (country market caps, all sizes) and the Emerging Index
// (which countries FTSE classes as emerging). Kept apart from `--exus` so the developed files and
// their hashes stay as logged. Log: data/exus-emerging-sources.json.
// Run: node scripts/measures/fetch-sources.mjs --exus-emerging
const FTSE_FACTSHEET = issue => `https://research.ftserussell.com/Analytics/FactSheets/Home/DownloadSingleIssue?issueName=${issue}&IsManual=false`;
const EXUS_EMERGING_FILES = {
  'divfundemerg.xls': { url: 'https://pages.stern.nyu.edu/~adamodar/pc/datasets/divfundemerg.xls',
    label: 'Damodaran, Dividend fundamentals by industry, Emerging Markets, updated 2026-01-05',
    note: 'Correction applied in scripts/measures/shock-history.py: the Coal & Related Energy row reports Total Dividends of $809,857M on a Market Cap of $416,250M (195% of market cap) beside its own Dividend Yield of 2.59%; the dividend total is a data error that lifts the emerging total-market yield from 2.63% to 4.48%. Rows whose dividends exceed market cap take Damodaran\'s own Dividend Yield x market cap. Emerging yield used: 2.625%; FTSE Emerging Index factsheet yield 2.58% (30 November 2026) agrees with the corrected figure.' },
  'ftse-global-all-cap-GEISLMS.pdf': { url: FTSE_FACTSHEET('GEISLMS'),
    label: 'FTSE Russell factsheet, FTSE Global All Cap Index: Country/Market Breakdown, Net MCap (USDm)' },
  'ftse-emerging-AWALLE.pdf': { url: FTSE_FACTSHEET('AWALLE'),
    label: 'FTSE Russell factsheet, FTSE Emerging Index: Country/Market Breakdown (FTSE emerging-market list) and dividend yield' },
};
if (process.argv.includes('--exus-emerging')) {
  mkdirSync('scripts/measures/data', { recursive: true });
  const fetched = new Date().toISOString().slice(0, 10), log = { fetched, files: {} };
  for (const [name, { url, label, note }] of Object.entries(EXUS_EMERGING_FILES)) {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (name.endsWith('.pdf') && buf.subarray(0, 4).toString() !== '%PDF') throw new Error(`${name}: not a PDF`);
    writeFileSync(`scripts/measures/data/${name}`, buf);
    log.files[name] = { url, label, ...(note ? { note } : {}), bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex') };
  }
  writeFileSync('scripts/measures/data/exus-emerging-sources.json', JSON.stringify(log, null, 2));
  console.log(JSON.stringify(log, null, 2));
  process.exit(0);
}

// `--market-access` fetches the Bank of England's "A millennium of macroeconomic data for the UK"
// (version 3.1) for the market-access threshold used by scripts/measures/run-draws.mjs: the highest
// UK public debt over GDP on record. The 27 MB workbook is not committed (.gitignore);
// scripts/measures/market-access.py extracts the series it uses. Log: data/market-access-sources.json.
// Run: node scripts/measures/fetch-sources.mjs --market-access
const BOE_MILLENNIUM = { name: 'boe-millennium-v3.1.xlsx', url: 'https://www.bankofengland.co.uk/-/media/boe/files/statistics/research-datasets/a-millennium-of-macroeconomic-data-for-the-uk.xlsx',
  label: 'Bank of England, A millennium of macroeconomic data for the UK, version 3.1, sheet "A1. Headline series", UK public sector debt as a % of nominal GDP, measures 1 and 2' };
if (process.argv.includes('--market-access')) {
  mkdirSync('scripts/measures/data', { recursive: true });
  const fetched = new Date().toISOString().slice(0, 10);
  const res = await fetch(BOE_MILLENNIUM.url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`${BOE_MILLENNIUM.name}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(`scripts/measures/data/${BOE_MILLENNIUM.name}`, buf);
  const log = { fetched, files: { [BOE_MILLENNIUM.name]: { url: BOE_MILLENNIUM.url, label: BOE_MILLENNIUM.label, bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex') } } };
  writeFileSync('scripts/measures/data/market-access-sources.json', JSON.stringify(log, null, 2));
  console.log(JSON.stringify(log, null, 2));
  process.exit(0);
}

if (process.argv.includes('--exus')) {
  mkdirSync('scripts/measures/data', { recursive: true });
  const fetched = new Date().toISOString().slice(0, 10), log = { fetched, files: {} };
  for (const [name, { url, label }] of Object.entries(EXUS_FILES)) {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    writeFileSync(`scripts/measures/data/${name}`, buf);
    log.files[name] = { url, label, bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex') };
  }
  writeFileSync('scripts/measures/data/exus-sources.json', JSON.stringify(log, null, 2));
  console.log(JSON.stringify(log, null, 2));
  process.exit(0);
}

if (process.argv.includes('--shocks')) {
  mkdirSync('scripts/measures/data', { recursive: true });
  const fetched = new Date().toISOString().slice(0, 10), log = { fetched, files: {} };
  for (const [id, label] of Object.entries(SHOCK_FRED)) {
    const text = await (await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`)).text();
    if (!text.startsWith('observation_date')) throw new Error(`${id}: unexpected response`);
    writeFileSync(`scripts/measures/data/${id}.csv`, `# ${label}\n# fetched ${fetched} from FRED\n${text}`);
    log.files[`${id}.csv`] = { url: `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`, label };
  }
  for (const [name, { url, label }] of Object.entries(SHOCK_FILES)) {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    writeFileSync(`scripts/measures/data/${name}`, buf);
    log.files[name] = { url, label, bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex') };
  }
  writeFileSync('scripts/measures/data/shock-sources.json', JSON.stringify(log, null, 2));
  console.log(JSON.stringify(log, null, 2));
  process.exit(0);
}

const SERIES = {
  K1NTOTL1ES000: 'BEA FAT 4.1: current-cost net stock, private nonresidential fixed assets ($M, year-end)',
  M1NTOTL1ES000: 'BEA FAT 4.4: current-cost depreciation, private nonresidential fixed assets ($M)',
  BOGZ1FL105013865A: 'Z.1 B.103: nonfinancial corporate nonresidential fixed assets, current cost ($M)',
  GDPA: 'BEA NIPA 1.1.5: GDP, annual ($B)',
  GNPA: 'BEA NIPA 1.7.5: GNP, annual ($B)',
  GDPCA: 'BEA NIPA 1.1.6: real GDP, annual (chained $B)',
  W170RC1A027NBEA: 'BEA NIPA 5.1: gross domestic investment ($B)',
  W994RC1A027NBEA: 'BEA NIPA 5.1: net lending or borrowing, private ($B)',
  AD01RC1A027NBEA: 'BEA NIPA 5.1: net lending or borrowing, government ($B)',
  A126RC1A027NBEA: 'BEA NIPA 5.1: gross private saving ($B)',
  LABSHPUSA156NRUG: 'Penn World Table 10.01: labor share of GDP, United States',
  IIPUSNETIQ: 'BEA IIP: US net international investment position ($M, quarterly)',
  NCBEILQ027S: 'Z.1 B.103: nonfinancial corporate equities, market value ($M, quarterly)',
  BCNSDODNS: 'Z.1 B.103: nonfinancial corporate debt securities and loans ($M, quarterly)',
  FBCELLQ027S: 'Z.1 L.108: domestic financial sectors, corporate equities, liability ($M, quarterly)',
  BOGZ1LM112090005Q: 'Z.1 B.104: nonfinancial noncorporate net worth, market value ($M, quarterly)',
  BOGZ1FA106121075Q: 'Z.1 F.103: nonfinancial corporate net dividends paid ($M SAAR, quarterly)',
  NCBCEBQ027S: 'Z.1 F.103: nonfinancial corporate equities, net issuance ($M SAAR, quarterly)',
  BOGZ1LM263064105Q: 'Z.1 L.133: rest of the world, US corporate equities, asset, market value ($M, quarterly)',
  BOGZ1LM883164105Q: 'Z.1 L.223: all domestic sectors, corporate equities, liability, market value ($M, quarterly)',
  FDHBFIN: 'Treasury/Fed: federal debt held by foreign and international investors ($B, quarterly)',
  FYGFDPUN: 'Treasury: federal debt held by the public ($M, quarterly)',
  A463RC1Q027SBEA: 'BEA NIPA 1.14: domestic nonfinancial corporate profits with IVA and CCAdj ($B SAAR)',
  B465RC1Q027SBEA: 'BEA NIPA 1.14: nonfinancial corporate taxes on corporate income, all levels ($B SAAR)',
  B075RC1Q027SBEA: 'BEA NIPA 3.2: federal taxes on corporate income ($B SAAR)',
  A054RC1Q027SBEA: 'BEA NIPA 1.12: taxes on corporate income, all levels ($B SAAR)',
  PNFIA: 'BEA NIPA 1.1.5: private nonresidential fixed investment ($B)',
  A024RC1A027NBEA: 'BEA NIPA 5.1: consumption of fixed capital, private ($B)',
  W202RC1A027NBEA: 'BEA NIPA 5.1: net private saving ($B)',
  W201RC1A027NBEA: 'BEA NIPA 5.1: net saving, national ($B)',
  W171RC1A027NBEA: 'BEA NIPA 5.1: net domestic investment ($B)',
  BOGZ1FL105012665A: 'Z.1 B.103: nonfinancial corporate residential structures, current cost ($M, year-end)',
  BOGZ1FL105012265A: 'Z.1 B.103: nonfinancial corporate residential equipment, current cost ($M, year-end)',
  NCBICBA027N: 'Z.1 B.103: nonfinancial corporate inventories excluding IVA, current cost ($M, year-end)',
  FYFSD: 'Treasury/OMB: federal surplus or deficit, fiscal year ($M)',
};

mkdirSync('scripts/measures/data', { recursive: true });
const data = {};
for (const [id, label] of Object.entries(SERIES)) {
  const res = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`);
  const text = await res.text();
  if (!text.startsWith('observation_date')) throw new Error(`${id}: unexpected response`);
  writeFileSync(`scripts/measures/data/${id}.csv`, `# ${label}\n# fetched ${new Date().toISOString().slice(0, 10)} from FRED\n${text}`);
  data[id] = Object.fromEntries(text.trim().split('\n').slice(1).map(l => l.split(',')).filter(([, v]) => v !== '' && v !== '.').map(([d, v]) => [d, +v]));
}
const yr = (id, y) => data[id][`${y}-01-01`];
const annualAvg = (id, y) => { const v = [1, 4, 7, 10].map(m => data[id][`${y}-${String(m).padStart(2, '0')}-01`]).filter(x => x != null); return v.length === 4 ? v.reduce((a, b) => a + b, 0) / 4 : null; };
const q4 = (id, y) => data[id][`${y}-10-01`];
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

const kY = range(2015, 2024).map(y => yr('K1NTOTL1ES000', y) / 1e3 / yr('GDPA', y));
const dep = range(2015, 2024).map(y => yr('M1NTOTL1ES000', y) / ((yr('K1NTOTL1ES000', y) + yr('K1NTOTL1ES000', y - 1)) / 2));
const nfp = range(2015, 2024).map(y => (yr('GNPA', y) - yr('GDPA', y)) / yr('GDPA', y));
const foreignShare = range(2015, 2024).map(y => -(yr('W994RC1A027NBEA', y) + yr('AD01RC1A027NBEA', y)) / yr('W170RC1A027NBEA', y));
const privSave = range(2015, 2024).map(y => yr('A126RC1A027NBEA', y) / yr('GDPA', y));
const corpShare = range(2015, 2024).map(y => yr('BOGZ1FL105013865A', y) / yr('K1NTOTL1ES000', y));
const out = {
  fetched: new Date().toISOString().slice(0, 10),
  capitalOutput_2015_2024_mean: mean(kY), capitalOutput_2024: kY.at(-1),
  capitalOutput_1990_2024_mean: mean(range(1990, 2024).map(y => yr('K1NTOTL1ES000', y) / 1e3 / yr('GDPA', y))),
  depreciationRate_2015_2024_mean: mean(dep), depreciationRate_2024: dep.at(-1),
  netFactorIncome_pctGdp_2015_2024_mean: mean(nfp), netFactorIncome_pctGdp_2024: nfp.at(-1),
  foreignFinancedShareOfInvestment_2015_2024_mean: mean(foreignShare),
  grossPrivateSaving_pctGdp_2015_2024_mean: mean(privSave),
  nfcShareOfPrivateNonresCapital_2015_2024_mean: mean(corpShare),
  pwtLaborShare_2015_2019_mean: mean(range(2015, 2019).map(y => yr('LABSHPUSA156NRUG', y)).filter(v => v != null)),
  realGdpGrowth_2015_2024_mean: Math.pow(yr('GDPCA', 2024) / yr('GDPCA', 2014), 1 / 10) - 1,
  z1_2025q4: {
    nfcEquity_T: q4('NCBEILQ027S', 2025) / 1e6, nfcDebt_T: q4('BCNSDODNS', 2025) / 1e6,
    finEquity_T: q4('FBCELLQ027S', 2025) / 1e6, noncorpNetWorth_T: q4('BOGZ1LM112090005Q', 2025) / 1e6,
  },
  z1_equityPlusDebt_over_gdp_2015_2025_mean: mean(range(2015, 2025).map(y => (annualAvg('NCBEILQ027S', y) + annualAvg('BCNSDODNS', y)) / 1e3 / yr('GDPA', y)).filter(v => !isNaN(v))),
  nfcPayout_pctGdp_2015_2024_mean: mean(range(2015, 2024).map(y => (annualAvg('BOGZ1FA106121075Q', y) - annualAvg('NCBCEBQ027S', y)) / 1e3 / yr('GDPA', y))),
  niip_2025q_last_T: Object.values(data.IIPUSNETIQ).at(-1) / 1e6, niip_last_date: Object.keys(data.IIPUSNETIQ).at(-1),
  rowShareOfUsCorpEquity_2015_2025_mean: mean(range(2015, 2025).map(y => annualAvg('BOGZ1LM263064105Q', y) / annualAvg('BOGZ1LM883164105Q', y))),
  rowShareOfUsCorpEquity_2025q3: data.BOGZ1LM263064105Q['2025-07-01'] / data.BOGZ1LM883164105Q['2025-07-01'],
  foreignShareOfDebtHeldByPublic_2025q3: data.FDHBFIN['2025-07-01'] * 1e3 / data.FYGFDPUN['2025-07-01'],
  nfcProfits_pctGdp_2015_2025_mean: mean(range(2015, 2025).map(y => annualAvg('A463RC1Q027SBEA', y) / yr('GDPA', y))),
  nfcCorpTax_pctGdp_2015_2025_mean: mean(range(2015, 2025).map(y => annualAvg('B465RC1Q027SBEA', y) / yr('GDPA', y))),
  federalShareOfCorpTax_2018_2025_mean: mean(range(2018, 2025).map(y => annualAvg('B075RC1Q027SBEA', y) / annualAvg('A054RC1Q027SBEA', y))),
  nfcFederalTaxOverProfits_2018_2025_mean: mean(range(2018, 2025).map(y => annualAvg('B465RC1Q027SBEA', y) * annualAvg('B075RC1Q027SBEA', y) / annualAvg('A054RC1Q027SBEA', y) / annualAvg('A463RC1Q027SBEA', y))),
  netPrivateNonresInvestment_pctGdp_2015_2024_mean: mean(range(2015, 2024).map(y => (yr('PNFIA', y) - yr('M1NTOTL1ES000', y) / 1e3) / yr('GDPA', y))),
  nfcDebtGrowth_pctGdp_2015_2025_mean: mean(range(2015, 2025).map(y => (annualAvg('BCNSDODNS', y) - annualAvg('BCNSDODNS', y - 1)) / 1e3 / yr('GDPA', y))),
  nfcDebt_over_gdp_2015_2025_mean: mean(range(2015, 2025).map(y => annualAvg('BCNSDODNS', y) / 1e3 / yr('GDPA', y))),
  z1_2025q3: { nfcEquity_T: data.NCBEILQ027S['2025-07-01'] / 1e6, nfcDebt_T: data.BCNSDODNS['2025-07-01'] / 1e6 },
  grossPrivateSavingLessPrivateCfc_pctGdp_2015_2024_mean: mean(range(2015, 2024).map(y => (yr('A126RC1A027NBEA', y) - yr('A024RC1A027NBEA', y)) / yr('GDPA', y))),
  netPrivateSaving_pctGdp_2015_2024_mean: mean(range(2015, 2024).map(y => yr('W202RC1A027NBEA', y) / yr('GDPA', y))),
  privateCfc_pctGdp_2015_2024_mean: mean(range(2015, 2024).map(y => yr('A024RC1A027NBEA', y) / yr('GDPA', y))),
  // Saving-retention check on US annual data, 1990-2024: OLS slope of the change in net domestic
  // investment / GDP on the change in net national saving / GDP (first differences avoid the trend).
  usSavingRetention_diff_1990_2024: (() => {
    const xs = [], ys = [];
    for (const y of range(1990, 2024)) {
      xs.push(yr('W201RC1A027NBEA', y) / yr('GDPA', y) - yr('W201RC1A027NBEA', y - 1) / yr('GDPA', y - 1));
      ys.push(yr('W171RC1A027NBEA', y) / yr('GDPA', y) - yr('W171RC1A027NBEA', y - 1) / yr('GDPA', y - 1));
    }
    const mx = mean(xs), my = mean(ys);
    return xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  })(),
  // Open economy (closure ruled 2026-12-07): the nation's net borrowing from abroad, minus private
  // plus government net lending (NIPA 5.1) over GDP, and the net international investment position
  // at the end of FY2025 (2025Q3).
  netBorrowingFromAbroad_pctGdp_2015_2024_mean: mean(range(2015, 2024).map(y => -(yr('W994RC1A027NBEA', y) + yr('AD01RC1A027NBEA', y)) / yr('GDPA', y))),
  niip_2025q3_T: data.IIPUSNETIQ['2025-07-01'] / 1e6,
  gdpa_last: Object.entries(data.GDPA).at(-1), gnpa_last: Object.entries(data.GNPA).at(-1),
  netFactorIncome_pctGdp_2025: (yr('GNPA', 2025) - yr('GDPA', 2025)) / yr('GDPA', 2025),
  nfcEquity_over_gdp_2015_2025_mean: mean(range(2015, 2025).map(y => annualAvg('NCBEILQ027S', y) / 1e3 / yr('GDPA', y))),
  nfcDebt_over_equityPlusDebt_2015_2025_mean: mean(range(2015, 2025).map(y => annualAvg('BCNSDODNS', y) / (annualAvg('NCBEILQ027S', y) + annualAvg('BCNSDODNS', y)))),
  capitalOutput_2025: yr('K1NTOTL1ES000', 2025) ? yr('K1NTOTL1ES000', 2025) / 1e3 / yr('GDPA', 2025) : null,
  // Tobin's q for nonfinancial corporations (ruled 2026-12-07, sixth ruling): market value of
  // equities plus debt securities and loans at year-end (Q4) over the replacement cost of
  // nonfinancial assets (Z.1 B.103 structures, equipment and intellectual property at current
  // cost, residential structures and equipment, inventories; land excluded), 2015-2025. No Z.1 q
  // ratio series was found on FRED.
  nfcTobinQ: (() => {
    const rc = y => yr('BOGZ1FL105013865A', y) + yr('BOGZ1FL105012665A', y) + yr('BOGZ1FL105012265A', y) + yr('NCBICBA027N', y);
    const years = range(2015, 2025);
    const q = years.map(y => (q4('NCBEILQ027S', y) + q4('BCNSDODNS', y)) / rc(y));
    const rcGdp = mean(years.map(y => rc(y) / 1e3 / yr('GDPA', y)));
    const eqDebtGdp = mean(years.map(y => (annualAvg('NCBEILQ027S', y) + annualAvg('BCNSDODNS', y)) / 1e3 / yr('GDPA', y)));
    return { yearEnd: Object.fromEntries(years.map((y, i) => [y, q[i]])), mean2015_2025: mean(q), yearEnd2025: q.at(-1),
      replacementCost_over_gdp_2015_2025_mean: rcGdp, replacementCost_2025_T: rc(2025) / 1e6,
      // Year-0 q in the core: mean (equity + debt) / GDP (annual averages of quarters) over mean
      // replacement cost / GDP, so equity, debt and replacement cost each keep their 2015-2025 share.
      ratioOfMeans2015_2025: eqDebtGdp / rcGdp };
  })(),
  federalDeficit_fy2025_B: -data.FYFSD['2025-09-30'] / 1e3,
};
writeFileSync('scripts/measures/data/summary.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
