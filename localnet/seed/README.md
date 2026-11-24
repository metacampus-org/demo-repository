# LocalNet campus seed catalogs

`localnet/deploy.mjs` loads a catalog for each campus slug in this order:

1. `localnet/seed/<slug>.json` — private/full catalog (gitignored; not committed)
2. `localnet/seed/sample-<slug>.json` — tracked sample with dummy departments, a few generic courses, and placeholder student learning outcomes

The sample files are synthetic. They do not come from a personal transcript. Each sample campus has two dummy departments, a handful of generic courses, three placeholder SLOs per course, and a mix of `badge.awarded` true/false so the C- issuance filter can be exercised. `transcript_summary.gpa` is always the string `"PLACEHOLDER"`. Grades, student identifiers, dates of birth, and real GPA values must never be added to either the samples or a private catalog that will be committed.

To use a private catalog locally, copy it to `localnet/seed/<slug>.json`. That path is gitignored. The deploy script mints at most three smoke-test badges per campus, and only for courses with `badge.awarded: true`. The full catalog stays off-chain because the committed badge app only has room for a few global keys.

Default slugs: `uw-bothell`, `uw-seattle`, `bellevue-college`, `seattle-central`, `ubc`.
