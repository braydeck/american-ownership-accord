// Red team, FINDINGS 3.9 (2026-12-02): Year-35 debt across top income-tax rates under the 3.9
// rulings with the postponed-income split (same transforms and inputs as
// scripts/redteam-deferred-income.mjs; imported, not duplicated). Everything else at defaults, so this
// is a one-dimensional sweep, not a retune. Writes scripts/output/redteam-deferred-income-toprate.json.
process.env.RT_SWEEP = '1';
await import('./redteam-deferred-income.mjs');
