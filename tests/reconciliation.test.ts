import test from "node:test";
import assert from "node:assert/strict";

import { reconcileUsage, type RawUsageRow } from "../src/usage.js";
import { isIsoDate } from "../src/dates.js";
import { loadFixtureDataset, loadRawFixture } from "./helpers.js";

test("reconciles the fixture with exact dedup, one quarantine and one grid gap", () => {
  const dataset = loadFixtureDataset();
  const { quality } = dataset;

  assert.deepEqual(quality.counts, {
    rawRows: 241,
    cleanRows: 239,
    exactDuplicatesRemoved: 1,
    quarantinedRows: 1,
    missingServiceDays: 1,
    expectedServiceDays: 240,
    dates: 30,
    services: 8,
    p95NullExcludedFieldWise: 2,
    negativeCostExcludedFieldWise: 1,
    p95ObservedRows: 237,
    costObservedRows: 238,
    anomaliesLogged: 6,
  });

  // 239 clean + 1 exact duplicate + 1 quarantined = 241 raw rows.
  assert.equal(
    quality.counts.cleanRows + quality.counts.exactDuplicatesRemoved + quality.counts.quarantinedRows,
    quality.counts.rawRows,
  );
  // 239 clean grid cells + 1 missing service-day = 30 dates x 8 services.
  assert.equal(
    quality.counts.cleanRows + quality.counts.missingServiceDays,
    quality.counts.expectedServiceDays,
  );
  assert.equal(dataset.rows.length, 239);
  assert.equal(dataset.range.from, "2026-10-01");
  assert.equal(dataset.range.to, "2026-10-30");
  assert.equal(dataset.range.days, 30);
  assert.deepEqual(dataset.services, [
    "auth-api",
    "ledger",
    "media-resize",
    "notifications",
    "payments-api",
    "reports",
    "search",
    "web-gateway",
  ]);
  assert.deepEqual(dataset.regions, {
    "auth-api": "ap-south-1",
    "ledger": "ap-south-1",
    "media-resize": "us-east-1",
    "notifications": "ap-south-1",
    "payments-api": "ap-south-1",
    "reports": "eu-west-1",
    "search": "ap-southeast-1",
    "web-gateway": "ap-south-1",
  });
  assert.equal(dataset.rows.every((row) => row.rawIndex >= 1 && row.rawIndex <= 241), true);
  assert.deepEqual(
    quality.checks.map((check) => [check.name, check.passed]),
    [
      ["Schema & value ranges", true],
      ["Region consistency", true],
      ["Row reconciliation", true],
      ["Service-day grid", true],
    ],
  );
});

test("drops only the exact duplicate on 2026-10-12 and keeps one canonical row", () => {
  const raw = loadRawFixture();
  const dataset = loadFixtureDataset();
  const { duplicates } = dataset.quality;

  assert.equal(duplicates.length, 1);
  const duplicate = duplicates[0]!;
  assert.equal(duplicate.rawIndex, 91);
  assert.equal(duplicate.duplicateOfRawIndex, 90);
  assert.equal(duplicate.row.date, "2026-10-12");
  assert.equal(duplicate.row.service, "payments-api");
  assert.deepEqual(duplicate.row, {
    date: "2026-10-12",
    service: "payments-api",
    region: "ap-south-1",
    requests: 92895,
    errors: 280,
    p95_ms: 167,
    cost_usd: 92.04,
  });
  // The two source rows are identical in every field.
  assert.deepEqual(raw[89], raw[90]);

  const cleanPayments = dataset.rows.filter(
    (row) => row.date === "2026-10-12" && row.service === "payments-api",
  );
  assert.equal(cleanPayments.length, 1);
  assert.equal(cleanPayments[0]!.rawIndex, 90);
  assert.equal(cleanPayments[0]!.requests, 92895);
  assert.equal(cleanPayments[0]!.errors, 280);
  assert.equal(cleanPayments[0]!.cost_usd, 92.04);
});

test("quarantines Payments-API on 2026-10-19 without merging or reattributing it", () => {
  const raw = loadRawFixture();
  const dataset = loadFixtureDataset();
  const { quarantined, missing } = dataset.quality;

  assert.equal(quarantined.length, 1);
  const held = quarantined[0]!;
  assert.equal(held.rawIndex, 152);
  assert.equal(held.reason, "case_conflict");
  assert.deepEqual(held.row, raw[151]);
  assert.deepEqual(held.row, {
    date: "2026-10-19",
    service: "Payments-API",
    region: "ap-south-1",
    requests: 588035,
    errors: 737,
    p95_ms: 46,
    cost_usd: 147.03,
  });
  assert.match(held.detail, /Quarantined without merging or reattribution/);

  // The canonical payments-api row on that date survives untouched.
  const canonicalPayments = dataset.rows.find(
    (row) => row.date === "2026-10-19" && row.service === "payments-api",
  );
  assert.ok(canonicalPayments);
  assert.equal(canonicalPayments.rawIndex, 147);
  assert.equal(canonicalPayments.requests, 95398);
  assert.equal(canonicalPayments.errors, 445);
  assert.equal(canonicalPayments.p95_ms, 183);
  assert.equal(canonicalPayments.cost_usd, 96.98);

  // The quarantine is neither normalised into payments-api nor reassigned to web-gateway.
  const oct19 = dataset.rows.filter((row) => row.date === "2026-10-19");
  assert.deepEqual(
    oct19.map((row) => row.service),
    ["auth-api", "ledger", "media-resize", "notifications", "payments-api", "reports", "search"],
  );
  assert.equal(
    dataset.rows.some((row) => row.service === "Payments-API"),
    false,
  );
  assert.equal(
    dataset.rows.some((row) => row.date === "2026-10-19" && row.service === "web-gateway"),
    false,
  );
  // None of the quarantined row's distinctive measures appear in any clean row.
  assert.equal(
    dataset.rows.some((row) => row.requests === 588035),
    false,
  );
  assert.equal(
    dataset.rows.some(
      (row) => row.date === "2026-10-19" && row.cost_usd === 147.03 && row.p95_ms === 46,
    ),
    false,
  );
  assert.equal(
    dataset.rows.filter((row) => row.service === "web-gateway").length,
    29,
  );

  assert.deepEqual(missing, [
    {
      date: "2026-10-19",
      service: "web-gateway",
      region: "ap-south-1",
      detail:
        "No clean record for web-gateway on 2026-10-19. Left missing; no interpolation or reattribution.",
    },
  ]);
});

test("excludes null latency and negative cost field-wise while retaining the rows", () => {
  const dataset = loadFixtureDataset();
  const { fieldExclusions, counts } = dataset.quality;

  assert.equal(counts.p95NullExcludedFieldWise, 2);
  assert.equal(counts.negativeCostExcludedFieldWise, 1);
  assert.equal(counts.p95ObservedRows, 237);
  assert.equal(counts.costObservedRows, 238);
  assert.deepEqual(
    fieldExclusions.p95.map((item) => [item.rawIndex, item.date, item.service, item.value]),
    [
      [38, "2026-10-05", "media-resize", null],
      [114, "2026-10-15", "auth-api", null],
    ],
  );
  assert.deepEqual(
    fieldExclusions.cost.map((item) => [item.rawIndex, item.date, item.service, item.value]),
    [[67, "2026-10-09", "search", -130.28]],
  );

  const mediaRow = dataset.rows.find(
    (row) => row.date === "2026-10-05" && row.service === "media-resize",
  );
  assert.ok(mediaRow);
  assert.equal(mediaRow.p95_ms, null);
  assert.equal(mediaRow.requests, 56975);
  assert.equal(mediaRow.errors, 584);
  assert.equal(mediaRow.cost_usd, 76.88);

  const authRow = dataset.rows.find(
    (row) => row.date === "2026-10-15" && row.service === "auth-api",
  );
  assert.ok(authRow);
  assert.equal(authRow.p95_ms, null);
  assert.equal(authRow.requests, 179434);
  assert.equal(authRow.errors, 425);
  assert.equal(authRow.cost_usd, 42.26);

  const searchRow = dataset.rows.find(
    (row) => row.date === "2026-10-09" && row.service === "search",
  );
  assert.ok(searchRow);
  assert.equal(searchRow.cost_usd, -130.28);
  assert.equal(searchRow.requests, 273809);
  assert.equal(searchRow.errors, 1695);
  assert.equal(searchRow.p95_ms, 248);
});

test("dedup and casing rules also hold on a small synthetic file", () => {
  const base: RawUsageRow = {
    date: "2026-01-01",
    service: "api",
    region: "r-1",
    requests: 10,
    errors: 1,
    p95_ms: 100,
    cost_usd: 1,
  };
  const synthetic: unknown[] = [
    base,
    { ...base },
    { ...base, service: "Api", requests: 7, p95_ms: 90 },
    { ...base, service: "web", requests: 5, errors: 0, p95_ms: null, cost_usd: -2 },
    { ...base, date: "not-a-date" },
  ];

  const dataset = reconcileUsage(synthetic);
  assert.deepEqual(dataset.quality.counts, {
    rawRows: 5,
    cleanRows: 2,
    exactDuplicatesRemoved: 1,
    quarantinedRows: 2,
    missingServiceDays: 0,
    expectedServiceDays: 2,
    dates: 1,
    services: 2,
    p95NullExcludedFieldWise: 1,
    negativeCostExcludedFieldWise: 1,
    p95ObservedRows: 1,
    costObservedRows: 1,
    anomaliesLogged: 5,
  });
  assert.deepEqual(
    dataset.quality.quarantined.map((item) => [item.reason, item.rawIndex]),
    [
      ["case_conflict", 3],
      ["invalid_schema", 5],
    ],
  );
  assert.equal(dataset.quality.checks.find((check) => check.name === "Schema & value ranges")?.passed, false);
  assert.equal(dataset.quality.checks.find((check) => check.name === "Row reconciliation")?.passed, true);
  assert.equal(dataset.quality.checks.find((check) => check.name === "Service-day grid")?.passed, true);
  assert.equal(dataset.rows.some((row) => row.service === "Api"), false);
});

test("quarantines all sides of a non-identical same-day conflict instead of choosing one", () => {
  const base: RawUsageRow = {
    date: "2026-01-02",
    service: "api",
    region: "r-1",
    requests: 10,
    errors: 1,
    p95_ms: 100,
    cost_usd: 1,
  };
  const dataset = reconcileUsage([
    base,
    { ...base, requests: 12 },
    { ...base, service: "web", requests: 5, errors: 0, p95_ms: 50, cost_usd: 2 },
  ]);

  assert.equal(dataset.quality.counts.cleanRows, 1);
  assert.equal(dataset.quality.counts.quarantinedRows, 2);
  assert.deepEqual(
    dataset.quality.quarantined.map((item) => [item.reason, item.rawIndex, item.row?.requests]),
    [
      ["key_conflict", 1, 10],
      ["key_conflict", 2, 12],
    ],
  );
  assert.deepEqual(
    dataset.rows.map((row) => row.service),
    ["web"],
  );
  assert.equal(dataset.quality.missing.length, 1);
  assert.equal(dataset.quality.missing[0]!.service, "api");
  assert.equal(dataset.quality.missing[0]!.date, "2026-01-02");
  assert.equal(dataset.quality.checks.every((check) => check.passed), true);
});

test("date validation accepts real calendar dates only", () => {
  assert.equal(isIsoDate("2026-10-01"), true);
  assert.equal(isIsoDate("2024-02-29"), true);
  assert.equal(isIsoDate("2026-02-29"), false);
  assert.equal(isIsoDate("2026-02-30"), false);
  assert.equal(isIsoDate("2026-13-01"), false);
  assert.equal(isIsoDate("2026-1-1"), false);
  assert.equal(isIsoDate(""), false);
});
