// Downloads the sources behind the public-sector perimeter inputs (src/lib/macro/public-sector.js,
// BUILD-BRIEF piece 5) into scripts/measures/data/perimeter/, records each file's URL, fetch date,
// size and SHA-256 in data/perimeter/sources.json, and prints the values the code quotes.
// Provenance:
//   - Federal Reserve, Financial Accounts of the United States (Z.1), current release CSV package
//     (z1_csv_files.zip): S.1311 federal government and S.13M state and local governments balance
//     sheets (S1311_s, S13M_s, end-of-quarter levels, $M) and S.13M income account (S13M_i_a, $M).
//   - BEA, "BEA Depreciation Estimates" (rates, service lives and declining-balance rates table).
//   - FRED: BEA NIPA rental of tenant-occupied nonfarm housing (DTRSRC1A027NBEA, $B, annual); Census
//     Housing Vacancy Survey renter-occupied units (ERNTOCCUSQ176N, thousands) and rental vacancy
//     rate (RRVRUSQ156N, %).
//   - Census/HUD Rental Housing Finance Survey 2024 public-use file (rhfspuf2024.csv, V1.0): the
//     columns scripts/measures/rhfs-opex.py uses are kept (rhfs2024_opex_columns.csv); the full
//     file's SHA-256 is recorded.
//   - Census Survey of Market Absorption, 2017 annual report, Table 2 (ann17t2.xlsx): median asking
//     rent of unfurnished apartments completed in 2016, United States ($1,480). Kept for the record;
//     the code now uses the latest completion year from the Census API (scripts/measures/fetch-soma.mjs).
// No randomness. Needs the system `unzip`.
// Run: node scripts/measures/fetch-perimeter-sources.mjs
import { writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const DIR = 'scripts/measures/data/perimeter';
mkdirSync(DIR, { recursive: true });
const fetched = new Date().toISOString().slice(0, 10), log = { fetched, files: {} };
const sha = buf => createHash('sha256').update(buf).digest('hex');
const get = async url => {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
};

const Z1_URL = 'https://www.federalreserve.gov/releases/z1/current/z1_csv_files.zip';
const Z1_KEEP = ['csv/S1311_s.csv', 'csv/S13M_s.csv', 'csv/S13M_i_a.csv',
  'data_dictionary/S1311_s.txt', 'data_dictionary/S13M_s.txt', 'data_dictionary/S13M_i_a.txt'];
const zip = await get(Z1_URL);
const tmp = join(tmpdir(), `z1-${process.pid}`);
mkdirSync(tmp, { recursive: true });
writeFileSync(join(tmp, 'z1.zip'), zip);
execFileSync('unzip', ['-o', '-q', join(tmp, 'z1.zip'), ...Z1_KEEP, '-d', tmp]);
for (const f of Z1_KEEP) {
  const buf = readFileSync(join(tmp, f)), name = `z1_${f.split('/').pop()}`;
  writeFileSync(join(DIR, name), buf);
  log.files[name] = { url: Z1_URL, member: f, bytes: buf.length, sha256: sha(buf) };
}
log.z1Package = { url: Z1_URL, bytes: zip.length, sha256: sha(zip) };
rmSync(tmp, { recursive: true, force: true });

const BEA_URL = 'https://apps.bea.gov/national/pdf/BEA_depreciation_rates.pdf';
const pdf = await get(BEA_URL);
writeFileSync(join(DIR, 'BEA_depreciation_rates.pdf'), pdf);
log.files['BEA_depreciation_rates.pdf'] = { url: BEA_URL, label: 'BEA Depreciation Estimates: rates, service lives, declining-balance rates', bytes: pdf.length, sha256: sha(pdf) };

const FRED = {
  DTRSRC1A027NBEA: 'BEA NIPA 2.4.5 line: rental of tenant-occupied nonfarm housing, annual ($B)',
  ERNTOCCUSQ176N: 'Census Housing Vacancy Survey: renter-occupied housing units, quarterly (thousands)',
  RRVRUSQ156N: 'Census Housing Vacancy Survey: rental vacancy rate, quarterly (%)',
};
for (const [id, label] of Object.entries(FRED)) {
  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`;
  const text = (await get(url)).toString();
  if (!text.startsWith('observation_date')) throw new Error(`${id}: unexpected response`);
  const body = `# ${label}\n# fetched ${fetched} from FRED\n${text}`;
  writeFileSync(join(DIR, `${id}.csv`), body);
  log.files[`${id}.csv`] = { url, label, bytes: body.length, sha256: sha(Buffer.from(body)) };
}
const RHFS_URL = 'https://www2.census.gov/programs-surveys/rhfs/Information/rhfspuf2024.csv';
const RHFS_COLS = ['CONTROLPUF', 'NUMUNITS_R', 'TOTCOLL', 'WEIGHT', 'OPPAY', 'OPINSUR', 'OPELGAS', 'OPWTRSWR', 'OPREP', 'OPMNG', 'OPPROTH', 'OPSECUR', 'OPLAND', 'OPOTHEX', 'OPTAX_R'];
const rhfs = await get(RHFS_URL);
const [rh, ...rr] = rhfs.toString().trim().split(/\r?\n/).map(l => l.split(','));
const idx = RHFS_COLS.map(c => rh.indexOf(c));
if (idx.some(i => i < 0)) throw new Error('RHFS: missing column');
const subset = [RHFS_COLS.join(','), ...rr.map(r => idx.map(i => r[i]).join(','))].join('\n') + '\n';
writeFileSync(join(DIR, 'rhfs2024_opex_columns.csv'), subset);
log.files['rhfs2024_opex_columns.csv'] = { url: RHFS_URL, label: 'Rental Housing Finance Survey 2024 PUF V1.0, columns used by scripts/measures/rhfs-opex.py',
  fullFileBytes: rhfs.length, fullFileSha256: sha(rhfs), bytes: subset.length, sha256: sha(Buffer.from(subset)) };
const SOMA_URL = 'https://www2.census.gov/programs-surveys/soma/tables/2017/2017-annual-absorptions/ann17t2.xlsx';
const soma = await get(SOMA_URL);
writeFileSync(join(DIR, 'soma2017_ann17t2.xlsx'), soma);
log.files['soma2017_ann17t2.xlsx'] = { url: SOMA_URL, label: 'Census SOMA 2017 report, Table 2: asking rent of unfurnished apartments completed in 2016 (median asking rent, United States)',
  bytes: soma.length, sha256: sha(soma) };
writeFileSync(join(DIR, 'sources.json'), JSON.stringify(log, null, 2));

// ── Values quoted in src/lib/macro/public-sector.js ──
const z1 = (file, date) => {
  const [hdr, ...rows] = readFileSync(join(DIR, file), 'utf8').trim().split('\n').map(l => l.split(','));
  const row = rows.find(r => r[0] === date);
  return Object.fromEntries(hdr.slice(1).map((k, i) => [k, Number(row[i + 1])]));
};
const fed = z1('z1_S1311_s.csv', '2025:Q3'), sl = z1('z1_S13M_s.csv', '2025:Q3'), slInc = z1('z1_S13M_i_a.csv', '2025');
const fredLast = (id, date) => readFileSync(join(DIR, `${id}.csv`), 'utf8').split('\n').find(l => l.startsWith(date))?.split(',')[1];
console.log(JSON.stringify({
  fetched,
  federal2025Q3: { totalFinancialAssets: fed['FL314090005.Q'], totalLiabilities: fed['FL314190005.Q'],
    marketableTreasuries: fed['FL313161105.Q'], nonmarketableTreasuries: fed['FL313169205.Q'], pensionClaimsOnSponsor: fed['FL343073045.Q'] },
  stateLocal2025Q3: { totalFinancialAssets: sl['FL214090005.Q'], totalLiabilities: sl['FL214190005.Q'],
    treasuriesExSlgs: sl['LM213061103.Q'], slgs: sl['FL213069200.Q'], municipalSecuritiesHeld: sl['LM213062003.Q'],
    municipalSecuritiesIssued: sl['FL213162005.Q'], usGovernmentLoans: sl['FL213169203.Q'], pensionClaimsOnSponsor: sl['FL223073045.Q'] },
  stateLocalIncome2025: { interestReceived: slInc['FU216130101.A'], interestPaid: slInc['FU216130095.A'] },
  tenantRent2025: fredLast('DTRSRC1A027NBEA', '2025-01-01'), renterUnits2025Q3: fredLast('ERNTOCCUSQ176N', '2025-07-01'),
  rentalVacancy2025Q3: fredLast('RRVRUSQ156N', '2025-07-01'),
  tenantRent2016: fredLast('DTRSRC1A027NBEA', '2016-01-01'),
  renterUnits2016: ['01', '04', '07', '10'].map(m => fredLast('ERNTOCCUSQ176N', `2016-${m}-01`)),
}, null, 2));
