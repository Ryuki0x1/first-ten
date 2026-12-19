import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

import { createServer } from "../src/server.js";
import { loadFixtureDataset } from "./helpers.js";

let server: Server;
let baseUrl: string;

before(async () => {
  const dataset = loadFixtureDataset();
  server = createServer(dataset);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

test("health endpoint and static assets are served with safe headers", async () => {
  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 200);
  assert.match(health.headers.get("content-type") ?? "", /application\/json/);
  assert.equal(health.headers.get("cache-control"), "no-store");
  assert.equal(health.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(await health.json(), {
    status: "ok",
    dates: 30,
    services: 8,
    cleanRows: 239,
  });

  const index = await fetch(`${baseUrl}/`);
  assert.equal(index.status, 200);
  assert.match(index.headers.get("content-type") ?? "", /text\/html/);
  assert.match(index.headers.get("content-security-policy") ?? "", /default-src 'self'/);
  const html = await index.text();
  assert.match(html, /First Ten — Operations morning brief/);
  assert.match(html, /Service health,/);
  assert.match(html, /src="\/app\.js"/);
  assert.match(html, /href="\/favicon\.svg"/);

  const css = await fetch(`${baseUrl}/styles.css`);
  assert.equal(css.status, 200);
  assert.match(css.headers.get("content-type") ?? "", /text\/css/);
  assert.match(await css.text(), /--teal: #0e5a52/);

  const js = await fetch(`${baseUrl}/app.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get("content-type") ?? "", /text\/javascript/);
  assert.match(await js.text(), /\/api\/dashboard/);

  const favicon = await fetch(`${baseUrl}/favicon.svg`);
  assert.equal(favicon.status, 200);
  assert.equal(favicon.headers.get("content-type"), "image/svg+xml");

  const font = await fetch(`${baseUrl}/fonts/newsreader-latin.woff2`);
  assert.equal(font.status, 200);
  assert.equal(font.headers.get("content-type"), "font/woff2");
  assert.ok((await font.arrayBuffer()).byteLength > 50_000);

  const head = await fetch(`${baseUrl}/`, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.ok(Number(head.headers.get("content-length")) > 1000);
});

test("GET /api/dashboard returns the reconciled default brief", async () => {
  const response = await fetch(`${baseUrl}/api/dashboard`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /application\/json/);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.match(response.headers.get("content-security-policy") ?? "", /default-src 'self'/);

  const payload = await response.json();
  assert.equal(payload.meta.filters.from, "2026-10-01");
  assert.equal(payload.meta.filters.to, "2026-10-30");
  assert.equal(payload.meta.filters.service, "all");
  assert.equal(payload.summary.requests, 44229319);
  assert.equal(payload.summary.errors, 167518);
  assert.equal(payload.summary.weightedErrorRatePct, 0.3787);
  assert.equal(payload.summary.observedCostUsd, 16713.25);
  assert.equal(payload.signal.status, "deteriorating");
  assert.equal(payload.signal.service.service, "search");
  assert.equal(payload.signal.window.days, 7);
  assert.equal(payload.signal.service.errorRateRatio, 3.206);
  assert.equal(payload.services.length, 8);
  assert.equal(payload.services[0].service, "search");
  assert.equal(payload.dataQuality.counts.rawRows, 241);
  assert.equal(payload.dataQuality.counts.cleanRows, 239);
  assert.equal(payload.dataQuality.counts.quarantinedRows, 1);
  assert.equal(payload.dataQuality.counts.missingServiceDays, 1);
  assert.equal(payload.dataQuality.quarantined[0].reason, "case_conflict");
  assert.equal(payload.dataQuality.quarantined[0].row.service, "Payments-API");

  const head = await fetch(`${baseUrl}/api/dashboard`, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.ok(Number(head.headers.get("content-length")) > 1000);
});

test("GET /api/dashboard applies date, service and search filters", async () => {
  const params = new URLSearchParams({
    from: "2026-10-17",
    to: "2026-10-30",
    service: "search",
    q: "ap-southeast-1",
  });
  const response = await fetch(`${baseUrl}/api/dashboard?${params.toString()}`);
  assert.equal(response.status, 200);
  const payload = await response.json();

  assert.deepEqual(payload.meta.filters, {
    from: "2026-10-17",
    to: "2026-10-30",
    service: "search",
    q: "ap-southeast-1",
  });
  assert.equal(payload.summary.days, 14);
  assert.equal(payload.summary.recordsIncluded, 14);
  assert.equal(payload.summary.servicesInView, 1);
  assert.equal(payload.services.length, 1);
  assert.equal(payload.services[0].service, "search");
  assert.equal(payload.signal.status, "deteriorating");
  assert.equal(payload.signal.service.service, "search");
  assert.equal(payload.signal.window.days, 7);

  const steady = await (await fetch(`${baseUrl}/api/dashboard?service=auth-api`)).json();
  assert.equal(steady.signal.status, "steady");
  assert.equal(steady.signal.service.service, "auth-api");
  assert.deepEqual(steady.services.map((item: { service: string }) => item.service), ["auth-api"]);

  const region = await (await fetch(`${baseUrl}/api/dashboard?q=eu`)).json();
  assert.deepEqual(region.services.map((item: { service: string }) => item.service), ["reports"]);
  assert.equal(region.signal.status, "steady");

  const noMatch = await (await fetch(`${baseUrl}/api/dashboard?q=nothing-here`)).json();
  assert.equal(noMatch.signal.status, "no_services");
  assert.equal(noMatch.services.length, 0);
  assert.equal(noMatch.summary.requests, 0);

  const shortRange = await (
    await fetch(`${baseUrl}/api/dashboard?from=2026-10-24&to=2026-10-30`)
  ).json();
  assert.equal(shortRange.signal.status, "insufficient_data");
  assert.equal(shortRange.signal.window, null);

  // The mixed-case service identifier is rejected, not silently normalised.
  const caseVariant = await fetch(`${baseUrl}/api/dashboard?service=Payments-API`);
  assert.equal(caseVariant.status, 400);
  assert.equal((await caseVariant.json()).field, "service");
});

test("GET /api/dashboard separates missing service-days from measured zeros and cost exclusions", async () => {
  const payload = await (await fetch(`${baseUrl}/api/dashboard`)).json();

  assert.equal(payload.summary.recordsIncluded, 239);
  assert.equal(payload.summary.requestsObservedRows, 239);
  assert.equal(payload.summary.errorsObservedRows, 239);
  assert.equal(payload.summary.costObservedRows, 238);
  assert.equal(payload.summary.costExcludedRows, 1);

  // web-gateway has no clean row on 2026-10-19: the service-day is missing, not a measured zero.
  const webGateway = payload.services.find(
    (item: { service: string }) => item.service === "web-gateway",
  );
  assert.equal(webGateway.daysInRange, 30);
  assert.equal(webGateway.daysObserved, 29);
  assert.deepEqual(webGateway.missingDates, ["2026-10-19"]);
  assert.equal(webGateway.requestsObservedRows, 29);
  assert.equal(webGateway.errorsObservedRows, 29);
  assert.equal(webGateway.costObservedRows, 29);
  assert.equal(webGateway.costExcludedRows, 0);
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

  // search on 2026-10-09 is observed for traffic, errors and p95; only negative cost is excluded.
  const search = payload.services.find((item: { service: string }) => item.service === "search");
  assert.equal(search.requestsObservedRows, 30);
  assert.equal(search.errorsObservedRows, 30);
  assert.equal(search.costObservedRows, 29);
  assert.equal(search.costExcludedRows, 1);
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

  const missingOnly = await (
    await fetch(
      `${baseUrl}/api/dashboard?service=web-gateway&from=2026-10-19&to=2026-10-19`,
    )
  ).json();
  assert.equal(missingOnly.summary.requests, 0);
  assert.equal(missingOnly.summary.errors, 0);
  assert.equal(missingOnly.summary.observedCostUsd, 0);
  assert.equal(missingOnly.summary.requestsObservedRows, 0);
  assert.equal(missingOnly.summary.errorsObservedRows, 0);
  assert.equal(missingOnly.summary.costObservedRows, 0);
  assert.equal(missingOnly.summary.costExcludedRows, 0);
  assert.equal(missingOnly.services[0].requestsObservedRows, 0);
  assert.equal(missingOnly.services[0].errorsObservedRows, 0);
  assert.equal(missingOnly.services[0].costObservedRows, 0);
  assert.equal(missingOnly.services[0].daysObserved, 0);
  assert.equal(missingOnly.services[0].daily[0].observed, false);
  assert.equal(missingOnly.services[0].daily[0].requests, null);
  assert.equal(missingOnly.services[0].daily[0].errors, null);
  assert.equal(missingOnly.services[0].daily[0].costUsd, null);

  const excludedOnly = await (
    await fetch(`${baseUrl}/api/dashboard?service=search&from=2026-10-09&to=2026-10-09`)
  ).json();
  assert.equal(excludedOnly.summary.requests, 273809);
  assert.equal(excludedOnly.summary.errors, 1695);
  assert.equal(excludedOnly.summary.observedCostUsd, 0);
  assert.equal(excludedOnly.summary.requestsObservedRows, 1);
  assert.equal(excludedOnly.summary.errorsObservedRows, 1);
  assert.equal(excludedOnly.summary.costObservedRows, 0);
  assert.equal(excludedOnly.summary.costExcludedRows, 1);
  assert.equal(excludedOnly.services[0].requestsObservedRows, 1);
  assert.equal(excludedOnly.services[0].errorsObservedRows, 1);
  assert.equal(excludedOnly.services[0].costObservedRows, 0);
  assert.equal(excludedOnly.services[0].costExcludedRows, 1);
  assert.equal(excludedOnly.services[0].daily[0].observed, true);
  assert.equal(excludedOnly.services[0].daily[0].requests, 273809);
  assert.equal(excludedOnly.services[0].daily[0].costUsd, null);
  assert.equal(excludedOnly.services[0].daily[0].costExcluded, true);
});

test("invalid query parameters return 400 with actionable field errors", async () => {
  const cases: Array<{ query: string; field: string; pattern: RegExp }> = [
    { query: "from=2026-02-30", field: "from", pattern: /real date/ },
    { query: "to=not-a-date", field: "to", pattern: /real date/ },
    { query: "from=2026-09-30", field: "from", pattern: /between 2026-10-01 and 2026-10-30/ },
    { query: "to=2026-10-31", field: "to", pattern: /between 2026-10-01 and 2026-10-30/ },
    { query: "from=2026-10-30&to=2026-10-01", field: "from", pattern: /on or before/ },
    { query: "service=unknown", field: "service", pattern: /Unknown service/ },
    { query: `q=${"x".repeat(65)}`, field: "q", pattern: /64 characters or fewer/ },
  ];

  for (const item of cases) {
    const response = await fetch(`${baseUrl}/api/dashboard?${item.query}`);
    assert.equal(response.status, 400, item.query);
    const payload = await response.json();
    assert.equal(payload.field, item.field, item.query);
    assert.match(payload.error, item.pattern, item.query);
  }
});

test("unknown routes and unsupported methods fail cleanly", async () => {
  const missingApi = await fetch(`${baseUrl}/api/unknown`);
  assert.equal(missingApi.status, 404);
  assert.deepEqual(await missingApi.json(), { error: "API route not found." });

  const postApi = await fetch(`${baseUrl}/api/dashboard`, { method: "POST" });
  assert.equal(postApi.status, 405);
  assert.equal(postApi.headers.get("allow"), "GET, HEAD");
  assert.match(postApi.headers.get("content-type") ?? "", /application\/json/);
  assert.match((await postApi.json()).error, /Method not allowed/);

  const putHealth = await fetch(`${baseUrl}/api/health`, { method: "PUT" });
  assert.equal(putHealth.status, 405);
  assert.equal(putHealth.headers.get("allow"), "GET, HEAD");

  const postStatic = await fetch(`${baseUrl}/`, { method: "POST" });
  assert.equal(postStatic.status, 405);
  assert.equal(postStatic.headers.get("allow"), "GET, HEAD");

  const missingStatic = await fetch(`${baseUrl}/missing-page.html`);
  assert.equal(missingStatic.status, 404);
  assert.match(missingStatic.headers.get("content-type") ?? "", /text\/plain/);

  const directory = await fetch(`${baseUrl}/fonts/`);
  assert.equal(directory.status, 404);
});

test("static server refuses traversal and never exposes the source data file", async () => {
  const attempts = [
    "/service-usage.json",
    "/%2e%2e%2fservice-usage.json",
    "/fonts/..%2f..%2fservice-usage.json",
    "/..%5cservice-usage.json",
    "/%2e%2e%2fpackage.json",
    "/.git%2fconfig",
  ];

  for (const attempt of attempts) {
    const response = await fetch(`${baseUrl}${attempt}`);
    assert.equal(response.status, 404, attempt);
    const body = await response.text();
    assert.equal(body.includes("payments-api"), false, attempt);
    assert.equal(body.includes('"dependencies"'), false, attempt);
  }

  const malformed = await fetch(`${baseUrl}/%E0%A4%A`);
  assert.equal(malformed.status, 400);
});
