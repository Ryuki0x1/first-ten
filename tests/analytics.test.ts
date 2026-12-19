import test from "node:test";
import assert from "node:assert/strict";

import {
  FilterError,
  SIGNAL_THRESHOLDS,
  buildDashboard,
  parseDashboardFilters,
  round,
  windowsForRange,
  type RawFilterInput,
} from "../src/analytics.js";
import type { ReconciledDataset } from "../src/usage.js";
import { loadFixtureDataset } from "./helpers.js";

function expectFilterError(
  dataset: ReconciledDataset,
  input: RawFilterInput,
  field: string,
  pattern: RegExp,
): void {
  assert.throws(
    () => parseDashboardFilters(input, dataset),
    (error: unknown) =>
      error instanceof FilterError && error.field === field && pattern.test(error.message),
  );
}

test("default dashboard reports reconciled totals and automatic search deterioration", () => {
  const dataset = loadFixtureDataset();
  const filters = parseDashboardFilters({}, dataset);
  const payload = buildDashboard(dataset, filters);

  assert.deepEqual(payload.meta.filters, {
    from: "2026-10-01",
    to: "2026-10-30",
    service: "all",
    q: "",
  });
  assert.equal(payload.meta.dataset.cleanRows, 239);
  assert.equal(payload.meta.dataset.rawRows, 241);
  assert.equal(payload.meta.dataset.days, 30);
  assert.equal(payload.meta.dataset.services.length, 8);

  // Summary metrics.
  assert.deepEqual(payload.summary, {
    servicesInView: 8,
    days: 30,
    recordsIncluded: 239,
    requests: 44229319,
    errors: 167518,
    requestsObservedRows: 239,
    errorsObservedRows: 239,
    weightedErrorRatePct: 0.3787,
    observedCostUsd: 16713.25,
    p95ObservedRows: 237,
    p95ExcludedRows: 2,
    costObservedRows: 238,
    costExcludedRows: 1,
  });

  // Weighted error rate is request-weighted, not a mean of daily percentages.
  assert.equal(payload.summary.weightedErrorRatePct, round((167518 / 44229319) * 100, 4));
  const dailySearchRates = payload.services
    .find((service) => service.service === "search")!
    .daily.map((point) => point.errorRatePct ?? 0);
  const unweightedMean = dailySearchRates.reduce((sum, value) => sum + value, 0) / dailySearchRates.length;
  assert.notEqual(
    round(unweightedMean, 4),
    payload.services.find((service) => service.service === "search")!.weightedErrorRatePct,
  );

  // Signal metadata and thresholds.
  const signal = payload.signal;
  assert.equal(signal.status, "deteriorating");
  assert.equal(signal.reason, null);
  assert.equal(signal.service?.service, "search");
  assert.deepEqual(signal.window, {
    days: 7,
    priorFrom: "2026-10-17",
    priorTo: "2026-10-23",
    recentFrom: "2026-10-24",
    recentTo: "2026-10-30",
    minObservedDays: 4,
  });
  assert.deepEqual(signal.scope, { servicesInView: 8, servicesCompared: 8, skipped: [] });
  assert.deepEqual(signal.thresholds, {
    errorRateDeltaPp: 0.25,
    errorRateRatio: 1.5,
    p95Ratio: 1.5,
    p95DeltaMs: 25,
  });
  assert.equal(SIGNAL_THRESHOLDS.errorRateDeltaPp, 0.25);

  // Search comparison, recent 24-30 Oct vs prior 17-23 Oct.
  const comparison = signal.service!;
  assert.equal(comparison.region, "ap-southeast-1");
  assert.equal(comparison.comparable, true);
  assert.equal(comparison.reason, null);
  assert.equal(comparison.deteriorating, true);
  assert.equal(comparison.errorSignal, true);
  assert.equal(comparison.latencySignal, true);
  assert.deepEqual(comparison.prior, {
    from: "2026-10-17",
    to: "2026-10-23",
    observedDays: 7,
    requests: 1605568,
    errors: 13495,
    weightedErrorRatePct: 0.8405,
    medianDailyP95Ms: 264,
    p95ObservedDays: 7,
  });
  assert.deepEqual(comparison.recent, {
    from: "2026-10-24",
    to: "2026-10-30",
    observedDays: 7,
    requests: 1564182,
    errors: 42156,
    weightedErrorRatePct: 2.6951,
    medianDailyP95Ms: 1102,
    p95ObservedDays: 7,
  });
  assert.equal(comparison.errorRateDeltaPp, 1.8546);
  assert.equal(comparison.errorRateRatio, 3.206);
  assert.equal(comparison.errorsRatio, 3.124);
  assert.equal(comparison.requestsChangePct, -2.58);
  assert.equal(comparison.excessErrorsAtPriorRate, 29009);
  assert.equal(comparison.p95DeltaMs, 838);
  assert.equal(comparison.p95Ratio, 4.174);
  assert.deepEqual(comparison.breadth, {
    recentErrorRateDays: 7,
    abovePriorMaxErrorRateDays: 7,
    recentP95Days: 7,
    abovePriorMedianP95Days: 7,
    abovePriorMaxP95Days: 7,
    allRecentErrorRatesAbovePriorMax: true,
    allRecentP95AbovePriorMax: true,
  });

  // Supporting daily series spans the full selected range, including the muted build-up.
  assert.equal(comparison.daily.length, 30);
  assert.equal(comparison.daily[0]!.date, "2026-10-01");
  assert.equal(comparison.daily[29]!.date, "2026-10-30");
  assert.equal(comparison.daily[29]!.errorRatePct, 3.5852);
  assert.equal(comparison.daily[29]!.p95Ms, 1389);
  assert.equal(comparison.daily[29]!.requests, 276439);
  assert.equal(comparison.daily[29]!.observed, true);

  // Errors in the lead-up were not flagged by the rule on the first day below threshold.
  assert.equal(comparison.daily[20]!.date, "2026-10-21");
  assert.equal(comparison.daily[20]!.errorRatePct, 0.9893);
});

test("service summaries are sorted by weighted error rate and respect field-wise exclusions", () => {
  const dataset = loadFixtureDataset();
  const payload = buildDashboard(dataset, parseDashboardFilters({}, dataset));

  assert.deepEqual(
    payload.services.map((service) => service.service),
    [
      "search",
      "reports",
      "media-resize",
      "payments-api",
      "notifications",
      "auth-api",
      "ledger",
      "web-gateway",
    ],
  );

  const search = payload.services.find((service) => service.service === "search")!;
  assert.equal(search.requests, 6930654);
  assert.equal(search.errors, 79002);
  assert.equal(search.weightedErrorRatePct, 1.1399);
  assert.equal(search.medianDailyP95Ms, 259.5);
  assert.equal(search.observedCostUsd, 3314.21);
  assert.equal(search.p95ObservedDays, 30);
  assert.equal(search.p95ExcludedDays, 0);
  assert.equal(search.costObservedRows, 29);
  assert.equal(search.costExcludedRows, 1);
  assert.equal(search.daysObserved, 30);
  assert.deepEqual(search.missingDates, []);
  assert.equal(search.daily.length, 30);

  // Only field-level cost is excluded; the traffic, error and p95 readings stay.
  assert.deepEqual(search.daily[8], {
    date: "2026-10-09",
    observed: true,
    requests: 273809,
    errors: 1695,
    errorRatePct: 0.619,
    p95Ms: 248,
    costUsd: null,
    costExcluded: true,
  });
  const searchValidCost = dataset.rows
    .filter((row) => row.service === "search" && row.cost_usd >= 0)
    .reduce((sum, row) => sum + row.cost_usd, 0);
  const searchAllCost = dataset.rows
    .filter((row) => row.service === "search")
    .reduce((sum, row) => sum + row.cost_usd, 0);
  assert.equal(search.observedCostUsd, round(searchValidCost, 2));
  assert.notEqual(search.observedCostUsd, round(searchAllCost, 2));
  assert.equal(round(searchValidCost - searchAllCost, 2), 130.28);
  assert.equal(search.medianDailyP95Ms, 259.5);

  const webGateway = payload.services.find((service) => service.service === "web-gateway")!;
  assert.equal(webGateway.requests, 15859181);
  assert.equal(webGateway.errors, 16013);
  assert.equal(webGateway.weightedErrorRatePct, 0.101);
  assert.equal(webGateway.medianDailyP95Ms, 44);
  assert.equal(webGateway.observedCostUsd, 3838.46);
  assert.equal(webGateway.daysObserved, 29);
  assert.equal(webGateway.daysInRange, 30);
  assert.equal(webGateway.p95ObservedDays, 29);
  assert.equal(webGateway.p95ExcludedDays, 0);
  assert.equal(webGateway.costExcludedRows, 0);
  assert.deepEqual(webGateway.missingDates, ["2026-10-19"]);
  assert.deepEqual(webGateway.daily[18], {
    date: "2026-10-19",
    observed: false,
    requests: null,
    errors: null,
    errorRatePct: null,
    p95Ms: null,
    costUsd: null,
    costExcluded: false,
  });

  const auth = payload.services.find((service) => service.service === "auth-api")!;
  assert.equal(auth.medianDailyP95Ms, 97);
  assert.equal(auth.p95ObservedDays, 29);
  assert.equal(auth.p95ExcludedDays, 1);
  assert.equal(auth.observedCostUsd, 1083.92);
  assert.deepEqual(auth.daily[14], {
    date: "2026-10-15",
    observed: true,
    requests: 179434,
    errors: 425,
    errorRatePct: 0.2369,
    p95Ms: null,
    costUsd: 42.26,
    costExcluded: false,
  });

  const media = payload.services.find((service) => service.service === "media-resize")!;
  assert.equal(media.medianDailyP95Ms, 425);
  assert.equal(media.p95ObservedDays, 29);
  assert.equal(media.p95ExcludedDays, 1);
  assert.equal(media.observedCostUsd, 2031.76);
  assert.equal(media.daily[4]!.date, "2026-10-05");
  assert.equal(media.daily[4]!.p95Ms, null);
  assert.equal(media.daily[4]!.requests, 56975);
  assert.equal(media.daily[4]!.errors, 584);
});

test("no service other than search is flagged on the full month", () => {
  const dataset = loadFixtureDataset();
  for (const service of dataset.services.filter((name) => name !== "search")) {
    const payload = buildDashboard(
      dataset,
      parseDashboardFilters({ service }, dataset),
    );
    assert.equal(payload.signal.status, "steady", service);
    assert.equal(payload.signal.service?.service, service, service);
    assert.equal(payload.signal.service?.comparable, true, service);
    assert.equal(payload.signal.service?.deteriorating, false, service);
    assert.equal(payload.signal.service?.errorSignal, false, service);
    assert.equal(payload.signal.service?.latencySignal, false, service);
    assert.equal(payload.signal.scope.servicesCompared, 1, service);
  }
});

test("filters scope the summary, signal and table together", () => {
  const dataset = loadFixtureDataset();

  const search = buildDashboard(dataset, parseDashboardFilters({ service: "search" }, dataset));
  assert.equal(search.meta.filters.service, "search");
  assert.deepEqual(search.services.map((service) => service.service), ["search"]);
  assert.equal(search.signal.status, "deteriorating");
  assert.equal(search.signal.service?.service, "search");
  assert.equal(search.summary.servicesInView, 1);
  assert.equal(search.summary.requests, 6930654);
  assert.equal(search.summary.weightedErrorRatePct, 1.1399);
  assert.equal(search.summary.observedCostUsd, 3314.21);
  assert.equal(search.summary.costExcludedRows, 1);
  assert.equal(search.summary.costObservedRows, 29);

  const auth = buildDashboard(dataset, parseDashboardFilters({ service: "auth-api" }, dataset));
  assert.equal(auth.signal.status, "steady");
  assert.equal(auth.signal.service?.service, "auth-api");
  assert.equal(auth.signal.service?.deteriorating, false);
  assert.equal(auth.services.length, 1);
  assert.equal(auth.summary.recordsIncluded, 30);
  assert.equal(auth.summary.p95ObservedRows, 29);
  assert.equal(auth.summary.p95ExcludedRows, 1);

  // Search text matches canonical service names and regions, case-insensitively.
  const eu = buildDashboard(dataset, parseDashboardFilters({ q: "eU" }, dataset));
  assert.equal(eu.meta.filters.q, "eU");
  assert.deepEqual(eu.services.map((service) => service.service), ["reports"]);
  assert.equal(eu.signal.status, "steady");
  assert.equal(eu.signal.service?.service, "reports");
  assert.equal(eu.signal.scope.servicesInView, 1);
  assert.equal(eu.summary.requests, 318140);

  const upperSearch = buildDashboard(dataset, parseDashboardFilters({ q: "  SEARCH  " }, dataset));
  assert.equal(upperSearch.meta.filters.q, "SEARCH");
  assert.deepEqual(upperSearch.services.map((service) => service.service), ["search"]);
  assert.equal(upperSearch.signal.status, "deteriorating");

  const region = buildDashboard(dataset, parseDashboardFilters({ q: "us-east" }, dataset));
  assert.deepEqual(region.services.map((service) => service.service), ["media-resize"]);
  assert.equal(region.signal.status, "steady");
  assert.equal(region.signal.service?.service, "media-resize");

  const noMatch = buildDashboard(dataset, parseDashboardFilters({ q: "no-such-service" }, dataset));
  assert.equal(noMatch.signal.status, "no_services");
  assert.equal(noMatch.signal.service, null);
  assert.equal(noMatch.signal.scope.servicesInView, 0);
  assert.equal(noMatch.services.length, 0);
  assert.deepEqual(noMatch.summary, {
    servicesInView: 0,
    days: 30,
    recordsIncluded: 0,
    requests: 0,
    errors: 0,
    requestsObservedRows: 0,
    errorsObservedRows: 0,
    weightedErrorRatePct: null,
    observedCostUsd: 0,
    p95ObservedRows: 0,
    p95ExcludedRows: 0,
    costObservedRows: 0,
    costExcludedRows: 0,
  });
});

test("date ranges choose equal end-of-range windows and handle short ranges honestly", () => {
  assert.deepEqual(windowsForRange("2026-10-01", "2026-10-30"), {
    days: 7,
    priorFrom: "2026-10-17",
    priorTo: "2026-10-23",
    recentFrom: "2026-10-24",
    recentTo: "2026-10-30",
    minObservedDays: 4,
  });
  assert.deepEqual(windowsForRange("2026-10-17", "2026-10-30"), {
    days: 7,
    priorFrom: "2026-10-17",
    priorTo: "2026-10-23",
    recentFrom: "2026-10-24",
    recentTo: "2026-10-30",
    minObservedDays: 4,
  });
  assert.deepEqual(windowsForRange("2026-10-23", "2026-10-30"), {
    days: 4,
    priorFrom: "2026-10-23",
    priorTo: "2026-10-26",
    recentFrom: "2026-10-27",
    recentTo: "2026-10-30",
    minObservedDays: 2,
  });
  assert.deepEqual(windowsForRange("2026-10-21", "2026-10-30"), {
    days: 5,
    priorFrom: "2026-10-21",
    priorTo: "2026-10-25",
    recentFrom: "2026-10-26",
    recentTo: "2026-10-30",
    minObservedDays: 3,
  });
  assert.equal(windowsForRange("2026-10-24", "2026-10-30"), null);
  assert.equal(windowsForRange("2026-10-20", "2026-10-20"), null);
  assert.equal(windowsForRange("2026-10-30", "2026-10-01"), null);

  const dataset = loadFixtureDataset();

  // Seven days is not enough for two 4-day windows; do not call that steady.
  const sevenDays = buildDashboard(
    dataset,
    parseDashboardFilters({ from: "2026-10-24", to: "2026-10-30" }, dataset),
  );
  assert.equal(sevenDays.signal.status, "insufficient_data");
  assert.equal(sevenDays.signal.service, null);
  assert.equal(sevenDays.signal.window, null);
  assert.match(sevenDays.signal.reason ?? "", /at least 8 calendar days/);
  assert.equal(sevenDays.summary.days, 7);
  assert.equal(sevenDays.summary.recordsIncluded, 56);
  assert.equal(sevenDays.summary.weightedErrorRatePct, 0.5993);
  assert.equal(sevenDays.services.length, 8);

  const oneDay = buildDashboard(
    dataset,
    parseDashboardFilters({ from: "2026-10-20", to: "2026-10-20" }, dataset),
  );
  assert.equal(oneDay.signal.status, "insufficient_data");
  assert.equal(oneDay.summary.recordsIncluded, 8);

  // Tail windows: 10 days -> 5 vs 5; 8 days -> 4 vs 4; 14 days -> 7 vs 7.
  const tenDays = buildDashboard(
    dataset,
    parseDashboardFilters({ from: "2026-10-21", to: "2026-10-30" }, dataset),
  );
  assert.equal(tenDays.signal.status, "deteriorating");
  assert.equal(tenDays.signal.service?.service, "search");
  assert.equal(tenDays.signal.window?.days, 5);
  assert.equal(tenDays.signal.window?.priorFrom, "2026-10-21");
  assert.equal(tenDays.signal.window?.priorTo, "2026-10-25");
  assert.equal(tenDays.signal.window?.recentFrom, "2026-10-26");
  assert.equal(tenDays.signal.window?.recentTo, "2026-10-30");
  assert.equal(tenDays.signal.service?.prior.weightedErrorRatePct, 1.2816);
  assert.equal(tenDays.signal.service?.recent.weightedErrorRatePct, 2.946);
  assert.equal(tenDays.signal.service?.errorRateRatio, 2.299);
  assert.equal(tenDays.signal.service?.p95Ratio, 1.958);

  const eightDays = buildDashboard(
    dataset,
    parseDashboardFilters({ from: "2026-10-23", to: "2026-10-30" }, dataset),
  );
  assert.equal(eightDays.signal.status, "deteriorating");
  assert.equal(eightDays.signal.window?.days, 4);
  assert.equal(eightDays.signal.window?.priorFrom, "2026-10-23");
  assert.equal(eightDays.signal.window?.priorTo, "2026-10-26");
  assert.equal(eightDays.signal.window?.recentFrom, "2026-10-27");
  assert.equal(eightDays.signal.window?.recentTo, "2026-10-30");
  assert.equal(eightDays.signal.service?.service, "search");
  assert.equal(eightDays.summary.recordsIncluded, 64);

  const fourteenDays = buildDashboard(
    dataset,
    parseDashboardFilters({ from: "2026-10-17", to: "2026-10-30" }, dataset),
  );
  assert.equal(fourteenDays.signal.status, "deteriorating");
  assert.equal(fourteenDays.signal.window?.days, 7);
  assert.equal(fourteenDays.summary.days, 14);
  assert.equal(fourteenDays.summary.recordsIncluded, 111);
  assert.equal(fourteenDays.summary.requests, 20344593);
  assert.equal(fourteenDays.summary.p95ExcludedRows, 0);
  assert.equal(fourteenDays.summary.costExcludedRows, 0);
  assert.equal(fourteenDays.signal.service?.prior.requests, 1605568);
  assert.equal(fourteenDays.signal.service?.recent.requests, 1564182);

  // Earlier in the month, search was not deteriorating: the detector must not cry wolf.
  const earlierSearch = buildDashboard(
    dataset,
    parseDashboardFilters({ from: "2026-10-01", to: "2026-10-14", service: "search" }, dataset),
  );
  assert.equal(earlierSearch.signal.status, "steady");
  assert.equal(earlierSearch.signal.service?.service, "search");
  assert.equal(earlierSearch.signal.service?.errorSignal, false);
  assert.equal(earlierSearch.signal.service?.latencySignal, false);
  assert.equal(earlierSearch.signal.service?.errorRateRatio, 0.995);
  assert.equal(earlierSearch.signal.service?.p95Ratio, 1.132);
  assert.equal(earlierSearch.summary.costExcludedRows, 1);
  assert.equal(earlierSearch.summary.p95ExcludedRows, 0);

  const earlierAll = buildDashboard(
    dataset,
    parseDashboardFilters({ from: "2026-10-01", to: "2026-10-14" }, dataset),
  );
  assert.equal(earlierAll.signal.status, "steady");
  assert.equal(earlierAll.signal.service?.deteriorating, false);
  assert.equal(earlierAll.summary.costExcludedRows, 1);
  assert.equal(earlierAll.summary.p95ExcludedRows, 1);
});

test("missing service-days reduce observations without being interpolated or skipped incorrectly", () => {
  const dataset = loadFixtureDataset();
  const filters = parseDashboardFilters(
    { from: "2026-10-13", to: "2026-10-26", service: "web-gateway" },
    dataset,
  );
  const payload = buildDashboard(dataset, filters);

  // Both 7-day windows still have enough observations (prior has 6 because 19 Oct is missing).
  assert.equal(payload.signal.status, "steady");
  assert.equal(payload.signal.scope.servicesCompared, 1);
  assert.equal(payload.signal.scope.skipped.length, 0);
  assert.equal(payload.signal.service?.comparable, true);
  assert.equal(payload.signal.window?.minObservedDays, 4);
  assert.equal(payload.signal.service?.prior.observedDays, 6);
  assert.equal(payload.signal.service?.recent.observedDays, 7);
  assert.equal(payload.signal.service?.daily.length, 14);
  assert.equal(payload.signal.service?.daily[6]!.date, "2026-10-19");
  assert.equal(payload.signal.service?.daily[6]!.observed, false);
  assert.equal(payload.summary.recordsIncluded, 13);
  assert.equal(payload.services[0]!.daysObserved, 13);
  assert.deepEqual(payload.services[0]!.missingDates, ["2026-10-19"]);
  assert.equal(payload.summary.servicesInView, 1);
});

test("filter inputs are validated instead of silently coerced", () => {
  const dataset = loadFixtureDataset();

  expectFilterError(dataset, { from: "2026-02-30" }, "from", /real date/);
  expectFilterError(dataset, { to: "30-10-2026" }, "to", /real date/);
  expectFilterError(dataset, { from: "2026-09-30" }, "from", /between 2026-10-01 and 2026-10-30/);
  expectFilterError(dataset, { to: "2026-10-31" }, "to", /between 2026-10-01 and 2026-10-30/);
  expectFilterError(dataset, { from: "2026-10-30", to: "2026-10-01" }, "from", /on or before/);
  expectFilterError(dataset, { service: "Search" }, "service", /Unknown service/);
  expectFilterError(dataset, { service: "not-a-service" }, "service", /Unknown service/);
  expectFilterError(dataset, { q: "x".repeat(65) }, "q", /64 characters or fewer/);

  // Empty values fall back to the full range / all services, and q is trimmed.
  assert.deepEqual(
    parseDashboardFilters(
      { from: "", to: "", service: "", q: "   " },
      dataset,
    ),
    { from: "2026-10-01", to: "2026-10-30", service: "all", q: "" },
  );
  assert.deepEqual(
    parseDashboardFilters(
      { from: "2026-10-17", to: "2026-10-30", service: "search", q: "  search  " },
      dataset,
    ),
    { from: "2026-10-17", to: "2026-10-30", service: "search", q: "search" },
  );
});
