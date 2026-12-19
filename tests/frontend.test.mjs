import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildDashboard, parseDashboardFilters } from "../src/analytics.ts";
import { reconcileUsage } from "../src/usage.ts";
import {
  applyInvalidFilterFallback,
  filtersToSearch,
  formatServicesHeading,
  repairInvertedDateRange,
  serviceRowDisplay,
  summaryDisplay,
  urlFallbackMessage,
} from "../public/ui-model.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rawRows = JSON.parse(await readFile(path.join(root, "service-usage.json"), "utf8"));
const dataset = reconcileUsage(rawRows);

test("missing service-day shows em dashes in summary and row, not invented zeros", () => {
  const payload = buildDashboard(
    dataset,
    parseDashboardFilters(
      { from: "2026-10-19", to: "2026-10-19", service: "web-gateway" },
      dataset,
    ),
  );
  assert.equal(payload.summary.servicesInView, 1);
  assert.equal(payload.summary.recordsIncluded, 0);
  assert.equal(payload.summary.requests, 0);
  assert.equal(payload.summary.costObservedRows, 0);

  const summary = summaryDisplay(payload.summary, 8);
  assert.equal(summary.errorRateHtml, "—");
  assert.equal(summary.requestsHtml, "—");
  assert.equal(summary.costHtml, "—");
  assert.equal(summary.errorRateNote, "No clean records in this view");
  assert.equal(summary.costNote, "No clean records in this view");
  assert.match(summary.requestsNote, /no clean records in this date range/);

  assert.equal(payload.services.length, 1);
  assert.deepEqual(serviceRowDisplay(payload.services[0]), {
    requests: "—",
    rate: "—",
    p95: "—",
    cost: "—",
  });
});

test("excluded cost on search 9 Oct shows em dash while traffic metrics stay real", () => {
  const payload = buildDashboard(
    dataset,
    parseDashboardFilters(
      { from: "2026-10-09", to: "2026-10-09", service: "search" },
      dataset,
    ),
  );
  assert.equal(payload.summary.recordsIncluded, 1);
  assert.equal(payload.summary.costObservedRows, 0);
  assert.equal(payload.summary.costExcludedRows, 1);
  assert.equal(payload.summary.observedCostUsd, 0);

  const summary = summaryDisplay(payload.summary, 8);
  assert.equal(summary.costHtml, "—");
  assert.match(summary.costNote, /1 negative reading excluded field-wise/);
  assert.match(summary.costNote, /0 of 1 rows counted/);
  assert.equal(summary.errorRateHtml, '0.62<span class="unit">%</span>');
  assert.equal(summary.requestsHtml, '273.8<span class="unit">K</span>');
  assert.equal(summary.errorRateNote, "1,695 errors ÷ 273,809 requests");

  assert.deepEqual(serviceRowDisplay(payload.services[0]), {
    requests: "273,809",
    rate: "0.62%",
    p95: "248",
    cost: "—",
  });
});

test("real zero values stay numeric in summary and rows", () => {
  const zeroSummary = {
    servicesInView: 1,
    days: 1,
    recordsIncluded: 1,
    requests: 0,
    errors: 0,
    weightedErrorRatePct: null,
    observedCostUsd: 0,
    p95ObservedRows: 0,
    p95ExcludedRows: 0,
    costObservedRows: 1,
    costExcludedRows: 0,
  };
  const zero = summaryDisplay(zeroSummary, 8);
  assert.equal(zero.requestsHtml, "0");
  assert.equal(zero.errorRateHtml, "—");
  assert.equal(zero.costHtml, '$0<span class="unit">.00</span>');
  assert.match(zero.costNote, /1 valid cost reading/);

  const zeroRate = summaryDisplay(
    { ...zeroSummary, requests: 100, weightedErrorRatePct: 0 },
    8,
  );
  assert.equal(zeroRate.errorRateHtml, '0.00<span class="unit">%</span>');
  assert.equal(zeroRate.errorRateNote, "0 errors ÷ 100 requests");
  assert.equal(zeroRate.requestsHtml, "100");

  assert.deepEqual(
    serviceRowDisplay({
      daysObserved: 1,
      requests: 0,
      weightedErrorRatePct: null,
      medianDailyP95Ms: 0,
      observedCostUsd: 0,
      costObservedRows: 1,
    }),
    { requests: "0", rate: "—", p95: "0", cost: "$0.00" },
  );
  assert.deepEqual(
    serviceRowDisplay({
      daysObserved: 1,
      requests: 100,
      weightedErrorRatePct: 0,
      medianDailyP95Ms: 0,
      observedCostUsd: 0,
      costObservedRows: 1,
    }),
    { requests: "100", rate: "0.00%", p95: "0", cost: "$0.00" },
  );
});

test("scorecard heading follows filtered service count including zero and one", () => {
  assert.equal(formatServicesHeading(8), "Eight services, one view.");
  assert.equal(formatServicesHeading(2), "Two services, one view.");
  assert.equal(formatServicesHeading(1), "One service, one view.");
  assert.equal(formatServicesHeading(0), "Zero services, one view.");
});

test("inverted shared URL keeps valid service/search filters and explains the fallback", () => {
  const params = new URLSearchParams(
    "from=2026-10-20&to=2026-10-10&service=auth-api&q=ap-south",
  );
  const step = repairInvertedDateRange(params);
  assert.deepEqual(step, { kind: "dates", inverted: true });
  // A valid non-inverted range is left untouched for the API.
  assert.equal(
    repairInvertedDateRange(
      new URLSearchParams("from=2026-10-10&to=2026-10-20&service=auth-api"),
    ),
    null,
  );
  // Invalid calendar dates are left for the API's validation message.
  assert.equal(
    repairInvertedDateRange(
      new URLSearchParams("from=2026-02-30&to=2026-02-01&service=auth-api"),
    ),
    null,
  );
  assert.equal(params.has("from"), false);
  assert.equal(params.has("to"), false);
  assert.equal(params.get("service"), "auth-api");
  assert.equal(params.get("q"), "ap-south");

  const filters = parseDashboardFilters(Object.fromEntries(params), dataset);
  const payload = buildDashboard(dataset, filters);
  assert.deepEqual(payload.meta.filters, {
    from: "2026-10-01",
    to: "2026-10-30",
    service: "auth-api",
    q: "ap-south",
  });
  assert.deepEqual(
    payload.services.map((service) => service.service),
    ["auth-api"],
  );

  const message = urlFallbackMessage([step], payload.meta.filters, payload.meta.dataset);
  assert.match(message, /date range was inverted/i);
  assert.match(message, /reset to 1–30 October 2026/);
  assert.match(message, /Kept service filter auth-api and search “ap-south”\./);

  assert.equal(
    filtersToSearch(payload.meta.filters, payload.meta.dataset),
    "?service=auth-api&q=ap-south",
  );
});

test("other invalid shared-link fields are repaired without dropping valid filters", () => {
  const serviceParams = new URLSearchParams(
    "from=2026-10-17&to=2026-10-30&service=unknown&q=search",
  );
  const serviceStep = applyInvalidFilterFallback(
    serviceParams,
    "service",
    'Unknown service "unknown". Use "all" or one of: auth-api.',
  );
  assert.deepEqual(serviceStep, { kind: "service", value: "unknown" });
  assert.equal(serviceParams.get("from"), "2026-10-17");
  assert.equal(serviceParams.get("to"), "2026-10-30");
  assert.equal(serviceParams.get("q"), "search");

  const serviceFilters = parseDashboardFilters(Object.fromEntries(serviceParams), dataset);
  const servicePayload = buildDashboard(dataset, serviceFilters);
  assert.deepEqual(servicePayload.meta.filters, {
    from: "2026-10-17",
    to: "2026-10-30",
    service: "all",
    q: "search",
  });
  const serviceMessage = urlFallbackMessage(
    [serviceStep],
    servicePayload.meta.filters,
    servicePayload.meta.dataset,
  );
  assert.match(serviceMessage, /Unknown service “unknown” was removed/);
  assert.match(
    serviceMessage,
    /Kept date range 17–30 October 2026 and search “search”\./,
  );

  const longQ = "x".repeat(70);
  const qParams = new URLSearchParams(
    `from=2026-10-20&to=2026-10-10&service=auth-api&q=${longQ}`,
  );
  const dateStep = applyInvalidFilterFallback(
    qParams,
    "from",
    "`from` must be on or before `to`.",
  );
  const qStep = applyInvalidFilterFallback(
    qParams,
    "q",
    "`q` must be 64 characters or fewer.",
  );
  assert.deepEqual(qStep, { kind: "q-truncated" });
  assert.equal(qParams.get("q").length, 64);
  assert.equal(qParams.get("service"), "auth-api");

  const multiFilters = parseDashboardFilters(Object.fromEntries(qParams), dataset);
  const multiPayload = buildDashboard(dataset, multiFilters);
  const multiMessage = urlFallbackMessage(
    [dateStep, qStep],
    multiPayload.meta.filters,
    multiPayload.meta.dataset,
  );
  assert.match(multiMessage, /date range was inverted/i);
  assert.match(multiMessage, /search text was trimmed to 64 characters/i);
  assert.match(multiMessage, /Kept service filter auth-api and the trimmed search text\./);
  assert.doesNotMatch(multiMessage, /xxxxxxxxxx/);
});

test("frontend wiring and styles keep the fixes connected", async () => {
  const app = await readFile(path.join(root, "public", "app.js"), "utf8");
  const css = await readFile(path.join(root, "public", "styles.css"), "utf8");

  assert.match(app, /from\s+"\/ui-model\.js"/);
  assert.match(app, /els\.servicesHeading\.textContent = formatServicesHeading\(services\.length\)/);
  assert.match(app, /summaryDisplay\(payload\.summary/);
  assert.match(app, /serviceRowDisplay\(service\)/);
  assert.match(app, /repairInvertedDateRange\(allowed\)/);
  assert.match(app, /applyInvalidFilterFallback\(allowed/);
  assert.match(app, /urlFallbackMessage\(/);
  assert.match(app, /filtersToSearch\(/);
  assert.match(app, /class="search-term"/);

  assert.match(app, /new ResizeObserver\(/);
  assert.match(app, /matchMedia\("\(min-width: 821px\)"\)/);
  assert.match(app, /setProperty\("--filter-dock-height"/);
  assert.match(app, /removeProperty\("--filter-dock-height"\)/);
  assert.match(
    css,
    /@media \(min-width: 821px\)\s*\{\s*html\s*\{\s*scroll-padding-top:\s*calc\(var\(--filter-dock-height,\s*104px\)\s*\+\s*16px\);/,
  );
  assert.doesNotMatch(css, /scroll-padding-top:\s*104px\s*;/);
  assert.match(
    css,
    /\.signal-deck strong\.search-term\s*\{[^}]*white-space:\s*normal;[^}]*overflow-wrap:\s*anywhere;/,
  );
  assert.match(css, /\.signal-main\s*\{[^}]*min-width:\s*0;/);
  assert.match(css, /\.filter-error\s*\{[^}]*overflow-wrap:\s*anywhere;/);
});
