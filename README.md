<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/logo-light.svg" />
    <img alt="First Ten" src="docs/logo-light.svg" width="320" />
  </picture>
</p>

<p align="center">
  <strong>Service health, before the stand-up.</strong><br />
  See what changed across eight services and where to investigate first.
</p>

[![First Ten demo — Search error rates rise from 0.84% to 2.70%](docs/first-ten.gif)](docs/first-ten.mp4)

## Overview

A small, editorial operations dashboard over `service-usage.json`. It reconciles thirty days of
service usage, computes an automatic morning signal, and keeps every exclusion visible.

The stack is deliberately lean: TypeScript on Node's built-in HTTP server, a zero-dependency ES
module frontend, and bundled open-source fonts. No framework, database or build step is needed to
run it.

## Run it

Requires Node 20 or newer.

```bash
npm ci && npm start
```

Open the printed address (default: <http://127.0.0.1:3000>). For later runs, use `npm start`.

```bash
npm run dev        # watch mode
npm run check      # typecheck + tests
npm test           # tests only
npm run typecheck  # TypeScript only
```

Environment overrides: `PORT` (default `3000`), `HOST` (default `127.0.0.1`), `DATA_FILE` (default
`service-usage.json`) and `PUBLIC_DIR` (default `public`). The data file is loaded once at startup;
restart after changing it.

## What the brief shows

- **Snapshot metrics** for the current view: weighted error rate, request volume and observed cost.
- **Morning signal**: an automatically computed deterioration check over equal recent and prior
  windows at the end of the selected range. In the default view it flags `search`; when a filtered
  view is quiet it says so instead of keeping the alert.
- **Supporting daily pattern**: weighted error rate and daily p95, with the prior and recent windows
  shaded, hover/tap values, and an expandable daily-values table.
- **Service scorecard**: all eight services sorted by weighted error rate, each with a sparkline of
  its own daily error rate. Service names drill into that service. Each sparkline uses its own scale.
- **Filters**: date range, service, and search across service names and regions. Filter state is
  kept in the URL so a view can be shared or reloaded. Invalid ranges show an inline error and keep
  the last good view.
- **Expandable data ledger**: reconciliations, exclusions, raw records and validation checks.

## Data reconciliation decisions

The source file is never edited. Reconciliation is deterministic and happens before aggregation in
[`src/usage.ts`](src/usage.ts).

| Check | Result |
| --- | --- |
| Raw rows | 241 |
| Exact duplicates removed | 1 |
| Quarantined rows | 1 |
| Clean rows | 239 |
| Expected service-days (30 dates × 8 services) | 240 |
| Missing service-days | 1 (239 clean + 1 missing = 240) |

- **Exact dedup only.** `2026-10-12 · payments-api` appears twice identically (source records #90
  and #91). The second copy is dropped; nothing is averaged or merged.
- **Casing conflict quarantined, not reattributed.** `2026-10-19` contains a canonical
  `payments-api` row and a mixed-case `Payments-API` row with different values (source record #152).
  The mixed-case row is held out completely: it is not lower-cased into `payments-api` and is not
  reassigned to any other service. In particular, it is **not** treated as `web-gateway`.
- **Missing stays missing.** After quarantine, `web-gateway` has no clean row on `2026-10-19`. That
  service-day is left as a gap in the table, sparklines and chart; nothing is interpolated.
- **Null latency excluded field-wise.** `p95_ms` is null for `2026-10-05 · media-resize` (#38) and
  `2026-10-15 · auth-api` (#114). Those rows stay in every total; only those readings are left out
  of latency medians. 237 of 239 clean rows carry a p95 reading.
- **Negative cost excluded field-wise.** `cost_usd` is `−$130.28` for `2026-10-09 · search` (#67).
  The row stays in traffic, error and latency totals; only the cost reading is left out of observed
  cost. 238 of 239 clean rows carry a valid cost.
- **Unresolved conflicts are never guessed.** If a future file has non-identical rows for the same
  canonical date and service, all sides are quarantined rather than choosing one.

The expandable data ledger in the UI shows these records, raw values and four checks:
schema/ranges, region consistency, row reconciliation and service-day grid. On this file all four
pass.

## Metric definitions

- **Weighted error rate** = sum of errors ÷ sum of requests. It is traffic-weighted, not an average
  of daily percentages. Default view: 0.38% (167,518 ÷ 44,229,319).
- **Median daily p95** = the median of the available daily `p95_ms` readings in the window. It is
  explicitly labelled as a median of daily p95 values and is **not** presented as a pooled p95.
  Reconstructing a true pooled p95 is impossible from daily summaries, so the app does not try.
- **Observed cost** = sum of non-negative `cost_usd` readings. Default view: $16,713.25.
- **Requests / errors** come from every clean row, including rows that had one field excluded.
- **Sparklines** plot daily weighted error rate per service on independent y-scales.

## Morning signal rule

For the selected range, the check uses only the equal windows at the **end** of that range:

- 14 or more calendar days → two 7-day windows.
- 8–13 calendar days → two windows of 4–6 days (`floor(days ÷ 2)`, capped at 7).
- Fewer than 8 days → `insufficient_data`; the app does not call a half-week split "steady".
- A window needs at least `max(2, ceil(windowDays ÷ 2))` observed days (4 of 7) to be compared.
  Missing service-days reduce observed days but are never filled in.

A service is flagged as deteriorating when **either**:

- weighted error rate rises by at least **0.25 pp** and **1.5×**, or
- median daily p95 rises by at least **25 ms** and **1.5×**.

Among flagged services, the one with the strongest ratio is surfaced; ties break on excess errors
then name. The rule is computed in [`src/analytics.ts`](src/analytics.ts), not hard-coded in the UI.
It is a threshold check on aggregate telemetry, not a health guarantee.

### Default result

Comparing **24–30 Oct** with the prior **17–23 Oct** flags only `search`:

- Weighted error rate: 0.84% → 2.70% (+1.85 pp, 3.21×).
- Errors: 13,495 → 42,156 (3.12×), about 29,009 more than the prior rate would predict.
- Median of daily p95 readings: 264 ms → 1,102 ms (4.17×).
- Every observed day in the recent window was worse than every day in the prior window on both
  measures; requests were 2.6% lower in aggregate. These are window totals and cannot rule out
  shorter peak-load or traffic-mix effects.

The source has usage totals, daily p95 and cost only. It contains no deploy, dependency or error-type
telemetry, so the UI says root cause is not established and suggests where to look next rather than
inventing a cause. Earlier ranges (for example 1–14 Oct) are correctly quiet for `search`.

## API

The server is a small Node HTTP handler in [`src/server.ts`](src/server.ts). It serves `public/`
and two read-only JSON routes; the source `service-usage.json` is never exposed as a static file.

### `GET /api/health`

```json
{ "status": "ok", "dates": 30, "services": 8, "cleanRows": 239 }
```

### `GET /api/dashboard`

Query parameters (all optional):

| Parameter | Values | Default |
| --- | --- | --- |
| `from`, `to` | Real calendar dates `YYYY-MM-DD` within the dataset range | `2026-10-01`, `2026-10-30` |
| `service` | `all` or a canonical lowercase service name | `all` |
| `q` | Case-insensitive text matched against service name and region, max 64 chars | empty |

Example:

```bash
curl "http://127.0.0.1:3000/api/dashboard?from=2026-10-17&to=2026-10-30&service=search"
```

The response contains `meta` (dataset, filters, definitions), `summary` (filtered metrics), `signal`
(status, windows, thresholds, top service comparison, breadth facts and daily series), `services`
(filtered summaries with daily points for sparklines) and `dataQuality` (full reconciliation ledger).
Invalid parameters return `400` with `{ "error": "...", "field": "..." }`; unknown API routes return
JSON `404`; non-GET/HEAD methods return `405` with `Allow: GET, HEAD`.

**Missing readings versus measured zeros.** Numeric totals (`requests`, `errors`, `observedCostUsd`)
stay additive sums over observed rows only, for compatibility; missing service-days are omitted, not
filled with zeros. Use the explicit observation counts to tell "no observations" from a measured
zero: `summary.requestsObservedRows`, `summary.errorsObservedRows` and `summary.costObservedRows`,
and the same fields on each entry in `services` (alongside `daysObserved`, `missingDates`,
`p95ObservedDays` / `p95ObservedRows`, and `costExcludedRows`). A zero numeric total with a zero
observation count means nothing was observed, whereas a zero with a positive count is a measured
zero. Daily points make the same distinction: a missing service-day has `observed: false` and all
values `null`; a field-wise exclusion has `observed: true`, non-null traffic/error readings, and
`costUsd: null` with `costExcluded: true` for the negative cost case. For example:

- `web-gateway` on `2026-10-19` is missing (no clean row): its daily point has `observed: false` and
  `requests: null`, and that day contributes nothing to `requestsObservedRows`,
  `errorsObservedRows` or `costObservedRows`. Querying only that date returns `requests: 0` with
  `requestsObservedRows: 0` and `daysObserved: 0`.
- `search` on `2026-10-09` is observed with `requests: 273809` and `errors: 1695`, but its negative
  cost is excluded field-wise: the daily point has `observed: true`, `requests: 273809` and
  `costUsd: null` with `costExcluded: true`. It counts in `requestsObservedRows` and
  `errorsObservedRows` but not in `costObservedRows` (which counts valid cost readings), and it is
  reported in `costExcludedRows`.

## Project layout

```text
service-usage.json     source fixture (untouched)
src/usage.ts           validation, exact dedup, quarantine, missing grid, exclusions
src/analytics.ts       filters, summaries, window selection, deterioration detector
src/dates.ts           UTC-safe calendar-date helpers
src/server.ts          static + JSON HTTP server, validation, security headers
public/                HTML, CSS, vanilla ES module UI, SVG favicon, bundled fonts
tests/                 node:test suites for reconciliation, analytics and HTTP API
```

## Checks

`npm run check` runs:

- `tsc --noEmit` with strict TypeScript.
- 28 `node:test` cases cover fixture reconciliation and synthetic edge cases, exact metric, signal,
  window, filter and false-positive coverage; atomic API/static headers, query validation, method
  handling, 404s and path-traversal refusal; lightweight frontend view-model coverage for
  unavailable metrics, filtered scorecard headings, shared-URL fallbacks and sticky-focus styles.

The UI was also exercised in headless Chrome at 1440, 1024, 820, 768, 390 and 320 px: no horizontal
overflow, no console errors on load, chart hover and touch-pin, daily table, service drill-down,
search/no-match/reset, invalid range, quiet service view, insufficient-days view, shared URLs and
expanded quality ledger.

## Limitations and next change

- **Single-process and read-only.** Data is reconciled in memory from one JSON file at boot. There
  is no database, authentication, write path or live refresh; restart to load a new file. It is
  intended for one local viewer or a trusted internal network.
- **Daily summaries only.** The app has daily p95 per service, not distributions or raw events. It
  therefore reports medians of daily p95 and never claims a pooled percentile.
- **Detection, not diagnosis.** The morning signal tells you where the aggregate shift is and how
  large it is; it cannot say which operation, dependency or deploy caused it.
- **Next change:** add one drill-down data source — error counts and latency by operation and
  upstream dependency, with deploy/change markers — so the existing signal can link directly to the
  slice that moved. If a pooled p95 becomes a requirement, ingest request histograms or quantile
  sketches at the same time instead of approximating one from daily values.

## Fonts

Newsreader and Instrument Sans are bundled locally under the SIL Open Font License 1.1. License
texts are in `public/fonts/OFL-Newsreader.txt` and `public/fonts/OFL-InstrumentSans.txt`.
