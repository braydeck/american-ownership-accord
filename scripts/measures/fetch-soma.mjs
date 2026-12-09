// Downloads the Census Survey of Market Absorption (SOMA) asking rents behind the NHC's new-to-stock
// rent ratio (NEW_TO_STOCK_RENT_RATIO in src/lib/macro/public-sector.js) into
// scripts/measures/data/perimeter/, records the query (without the key), fetch date, size and SHA-256
// in data/perimeter/soma-sources.json, and prints the values the code quotes.
// Provenance:
//   - Census Bureau API, timeseries/soma (https://api.census.gov/data/timeseries/soma; variables at
//     .../variables.json): asking rent (TABLE_TOPIC_CODE 1) of apartments (UNIT_TYPE_CODE R), annual
//     estimates (ESTIMATE_TYPE_CODE A, published under COMP_QTR 4), United States, by furnished /
//     unfurnished (COL_CHAR_CODE 9), all units completed (COL_ABS_CODE 0), every completion year.
//     SOMA covers privately financed, nonsubsidized apartments in buildings of 5 or more units. The
//     median row is UNIQ_ROW_CHAR_CODE 12 (completions through 2018) or 137 (2019 on); the
//     unfurnished column is UNIQ_COL_CHAR_CODE 47 (through 2018) or 96 (2019 on). Codes checked
//     against the variable list's labels ('Median (dollars)', 'Unfurnished') on 2026-12-09.
//   - The stock-average rent of the same year comes from the FRED files already in data/perimeter/
//     (fetched by fetch-perimeter-sources.mjs): BEA tenant-occupied rent (DTRSRC1A027NBEA) over the
//     year's quarterly mean of renter-occupied homes (ERNTOCCUSQ176N).
// Needs a Census API key in the environment, never written to disk by this script:
//   set -a; . ~/.config/american-ownership/census.env; set +a
// No randomness.
// Run: node scripts/measures/fetch-soma.mjs
import { writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const KEY = process.env.CENSUS_API_KEY;
if (!KEY) throw new Error('CENSUS_API_KEY is not set (see the header)');
const DIR = 'scripts/measures/data/perimeter';
const fetched = new Date().toISOString().slice(0, 10);
const sha = buf => createHash('sha256').update(buf).digest('hex');

const VARS = ['ESTIMATE', 'MOE', 'TABLE_STUB_NAME', 'TABLE_STUB_CODE', 'UNIQ_ROW_CHAR_CODE', 'ROW_CHAR_ORD', 'COL_CHAR_CODE',
  'UNIQ_COL_CHAR_CODE', 'COL_ABS_CODE', 'UNIQ_COL_ABS_CODE', 'NUM_FORMAT_TYPE', 'COMP_YEAR', 'COMP_PERIOD_CODE', 'COST_CAT_PERIOD_CODE'];
const QUERY = `get=${VARS.join(',')}&for=us:*&TABLE_TOPIC_CODE=1&UNIT_TYPE_CODE=R&ESTIMATE_TYPE_CODE=A&COMP_QTR=4&COL_CHAR_CODE=9&COL_ABS_CODE=0`;
const BASE = 'https://api.census.gov/data/timeseries/soma';
const res = await fetch(`${BASE}?${QUERY}&key=${KEY}`);
const text = await res.text();
if (!res.ok || !text.startsWith('[[')) throw new Error(`Census API: HTTP ${res.status}: ${text.replaceAll(KEY, '<key>').slice(0, 300)}`);
if (text.includes(KEY)) throw new Error('Census API response contains the key; not saved');
const FILE = 'soma_api_asking_rent_apartments_annual.json';
writeFileSync(join(DIR, FILE), text);
writeFileSync(join(DIR, 'soma-sources.json'), JSON.stringify({ fetched, files: { [FILE]: {
  url: `${BASE}?${QUERY}&key=<CENSUS_API_KEY>`,
  label: 'Census SOMA API: asking rent of apartments completed in each year, annual estimates, United States, furnished and unfurnished, all units completed',
  bytes: Buffer.byteLength(text), sha256: sha(text) } } }, null, 2));

const [hdr, ...rows] = JSON.parse(text);
const recs = rows.map(r => Object.fromEntries(hdr.map((k, i) => [k, r[i]])));
const medians = recs.filter(r => ['12', '137'].includes(r.UNIQ_ROW_CHAR_CODE) && ['47', '96'].includes(r.UNIQ_COL_CHAR_CODE) && r.ESTIMATE != null)
  .map(r => ({ year: Number(r.COMP_YEAR), medianAskingMonthly: Number(r.ESTIMATE), moe: r.MOE == null ? null : Number(r.MOE) }))
  .sort((a, b) => a.year - b.year);
const latest = medians.at(-1);
const fred = id => readFileSync(join(DIR, `${id}.csv`), 'utf8').split('\n').filter(l => /^\d{4}-/.test(l)).map(l => l.split(','));
const rent = Number(fred('DTRSRC1A027NBEA').find(([d]) => d.startsWith(`${latest.year}-`))[1]);
const units = fred('ERNTOCCUSQ176N').filter(([d]) => d.startsWith(`${latest.year}-`)).map(([, v]) => Number(v));
if (units.length !== 4) throw new Error(`ERNTOCCUSQ176N: ${units.length} quarters for ${latest.year}`);
const stockMonthly = rent * 1e9 / (units.reduce((a, b) => a + b) / 4 * 1e3) / 12;
console.log(JSON.stringify({ fetched, unfurnishedMedianAskingByCompletionYear: medians, latest,
  stockAverage: { year: latest.year, tenantRentB: rent, renterUnitsK: units, monthly: +stockMonthly.toFixed(2) },
  newToStockRatio: +(latest.medianAskingMonthly / stockMonthly).toFixed(4) }, null, 2));
