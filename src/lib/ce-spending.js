// Household spending by income fifth: BLS Consumer Expenditure Surveys 2025. A data module with no
// imports, shared by src/lib/cost-of-living.js (prices by fifth) and src/lib/household-model.js
// (consumption taxes charged by spending, FINDINGS item 1.6, ruled 2026-11-29). cost-of-living.js
// imports household-model.js, so the data lives here to avoid an import cycle.
// BLS Consumer Expenditure Surveys 2025, Table 1101, quintiles of income before taxes (released
// Oct 2026) [S]. Annual means per consumer unit. Cash spending only: cash contributions and personal
// insurance and pensions are left out, and owned dwellings are homeowners' cash costs (mortgage
// interest, property taxes, maintenance), which rent changes do not move. Other vehicle expenses
// exclude vehicle insurance, shown on its own.
export const CE_QUINTILES = [
  { key: 'q1', label: 'Lowest fifth', income: 18125, persons: 1.5, cus: 27.770e6 },
  { key: 'q2', label: 'Second fifth', income: 46080, persons: 2.1, cus: 27.543e6 },
  { key: 'q3', label: 'Middle fifth', income: 78584, persons: 2.5, cus: 27.778e6 },
  { key: 'q4', label: 'Fourth fifth', income: 126349, persons: 2.9, cus: 27.353e6 },
  { key: 'q5', label: 'Top fifth', income: 286188, persons: 3.2, cus: 27.551e6 },
];
// [line key in the basket, CE means for q1..q5, how the line is priced (a CPI_LINES key, 'owned', or 'health')]
export const CE_ROWS = [
  ['foodHome',      [3600, 5079, 6002, 7504, 10308], 'foodHome'],
  ['foodAway',      [1556, 2389, 3699, 4999, 8108], 'foodAway'],
  ['alcohol',       [215, 356, 427, 659, 1502], 'alcohol'],
  ['rent',          [6306, 6707, 7290, 6039, 5008], 'rent'],
  ['owned',         [3807, 5383, 7415, 11275, 22136], 'owned'],
  ['lodging',       [255, 599, 914, 1250, 3825], 'lodging'],
  ['electricity',   [1321, 1692, 1828, 2089, 2505], 'electricity'],
  ['natgas',        [365, 504, 508, 609, 825], 'natgas'],
  ['fuelOil',       [78, 97, 119, 138, 216], 'fuelOil'],
  ['communication', [860, 1257, 1493, 1788, 1969], 'communication'],
  ['water',         [509, 759, 850, 1007, 1293], 'water'],
  ['furnishings',   [1078 + 494 + 1109, 1161 + 692 + 1382, 1444 + 783 + 1843, 2174 + 884 + 2562, 4324 + 1371 + 4902], 'furnishings'],
  ['apparel',       [825, 1153, 1541, 2289, 4262], 'apparel'],
  ['vehicles',      [2013, 2222, 4602, 6059, 10255], 'newVehicles'],
  ['motorFuel',     [1246, 1924, 2503, 3208, 3652], 'motorFuel'],
  ['vehicleOther',  [2057 - 1011, 3375 - 1758, 4389 - 2199, 5806 - 2661, 8233 - 3147], 'vehicleParts'],
  ['vehicleIns',    [1011, 1758, 2199, 2661, 3147], 'vehicleIns'],
  ['transit',       [485, 553, 770, 1130, 3067], 'airfare'],
  ['health',        [2600 + 805 + 411, 3466 + 836 + 541, 4177 + 1017 + 631, 5027 + 1444 + 724, 6301 + 2204 + 1054], 'health'],
  ['medSupplies',   [133, 151, 274, 234, 350], 'medCommodities'],
  ['recreation',    [1635 + 33, 2121 + 78, 2743 + 91, 4677 + 119, 9282 + 248], 'recreation'],
  ['personalCare',  [414, 604, 810, 1136, 1978], 'personalCare'],
  ['education',     [812, 518, 930, 857, 4803], 'education'],
  ['tobacco',       [311, 375, 399, 492, 247], 'tobacco'],
  ['misc',          [752, 900, 1031, 1722, 2281], 'personalServices'],
];
// How each CE row is taxed, by its `priced` key: 'vat' (VAT base), 'fat' (financial services and
// insurance, taxed by the FAT), 'none' (rents, fees), 'owned' (homeowners' cash costs, not taxed),
// 'health' (premiums and out-of-pocket care; premiums are insurance, and households' own care is in
// the VAT base under Canonical §3.1, so this row is mixed). Must match the `tax` field of the CPI line
// each row is priced on; cost-of-living.js checks that at load.
export const CE_PRICED_TAX = {
  foodHome: 'vat', foodAway: 'vat', alcohol: 'vat', rent: 'none', owned: 'owned', lodging: 'vat',
  electricity: 'vat', natgas: 'vat', fuelOil: 'vat', communication: 'vat', water: 'vat', furnishings: 'vat',
  apparel: 'vat', newVehicles: 'vat', motorFuel: 'vat', vehicleParts: 'vat', vehicleIns: 'fat', airfare: 'vat',
  health: 'health', medCommodities: 'vat', recreation: 'vat', personalCare: 'vat', education: 'vat',
  tobacco: 'vat', personalServices: 'vat',
};
