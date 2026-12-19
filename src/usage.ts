import { isIsoDate } from "./dates.js";

export interface RawUsageRow {
  date: string;
  service: string;
  region: string;
  requests: number;
  errors: number;
  p95_ms: number | null;
  cost_usd: number;
}

export interface CleanUsageRow extends RawUsageRow {
  /** 1-based position in the original JSON array. */
  rawIndex: number;
}

export interface QuarantinedRecord {
  rawIndex: number;
  reason: "invalid_schema" | "case_conflict" | "non_canonical_service" | "key_conflict";
  detail: string;
  row: RawUsageRow | null;
}

export interface DuplicateRecord {
  rawIndex: number;
  duplicateOfRawIndex: number;
  row: RawUsageRow;
}

export interface MissingServiceDay {
  date: string;
  service: string;
  region: string | null;
  detail: string;
}

export interface P95Exclusion {
  rawIndex: number;
  date: string;
  service: string;
  value: null;
  treatment: string;
}

export interface CostExclusion {
  rawIndex: number;
  date: string;
  service: string;
  value: number;
  treatment: string;
}

export interface QualityCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface DataQuality {
  counts: {
    rawRows: number;
    cleanRows: number;
    exactDuplicatesRemoved: number;
    quarantinedRows: number;
    missingServiceDays: number;
    expectedServiceDays: number;
    dates: number;
    services: number;
    p95NullExcludedFieldWise: number;
    negativeCostExcludedFieldWise: number;
    p95ObservedRows: number;
    costObservedRows: number;
    anomaliesLogged: number;
  };
  duplicates: DuplicateRecord[];
  quarantined: QuarantinedRecord[];
  missing: MissingServiceDay[];
  fieldExclusions: {
    p95: P95Exclusion[];
    cost: CostExclusion[];
  };
  checks: QualityCheck[];
}

export interface ReconciledDataset {
  rows: CleanUsageRow[];
  dates: string[];
  services: string[];
  regions: Record<string, string>;
  range: { from: string; to: string; days: number };
  quality: DataQuality;
}

type ValidationResult =
  | { ok: true; row: RawUsageRow }
  | { ok: false; reason: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateUsageRow(value: unknown): ValidationResult {
  if (!isRecord(value)) return { ok: false, reason: "Row is not an object." };

  const { date, service, region, requests, errors, p95_ms: p95, cost_usd: cost } = value;

  if (typeof date !== "string" || !isIsoDate(date)) {
    return { ok: false, reason: "date must be a real calendar date written as YYYY-MM-DD." };
  }
  if (typeof service !== "string" || service.length === 0 || service !== service.trim()) {
    return { ok: false, reason: "service must be a non-empty string without surrounding whitespace." };
  }
  if (typeof region !== "string" || region.length === 0 || region !== region.trim()) {
    return { ok: false, reason: "region must be a non-empty string without surrounding whitespace." };
  }
  if (!Number.isInteger(requests) || (requests as number) < 0) {
    return { ok: false, reason: "requests must be a non-negative integer." };
  }
  if (
    !Number.isInteger(errors) ||
    (errors as number) < 0 ||
    (errors as number) > (requests as number)
  ) {
    return { ok: false, reason: "errors must be an integer between 0 and requests." };
  }
  if (p95 !== null && (typeof p95 !== "number" || !Number.isFinite(p95) || p95 < 0)) {
    return { ok: false, reason: "p95_ms must be null or a finite non-negative number." };
  }
  if (typeof cost !== "number" || !Number.isFinite(cost)) {
    return { ok: false, reason: "cost_usd must be a finite number." };
  }

  return {
    ok: true,
    row: {
      date,
      service,
      region,
      requests: requests as number,
      errors: errors as number,
      p95_ms: p95 as number | null,
      cost_usd: cost,
    },
  };
}

/** Full-record fingerprint used for exact-only deduplication. */
function fingerprint(row: RawUsageRow): string {
  return JSON.stringify([
    row.date,
    row.service,
    row.region,
    row.requests,
    row.errors,
    row.p95_ms,
    row.cost_usd,
  ]);
}

interface IndexedRow {
  rawIndex: number;
  row: RawUsageRow;
}

/**
 * Reconcile raw usage rows without inventing or silently repairing data.
 *
 * Order of operations:
 *   1. Validate schema and field ranges.
 *   2. Drop only byte-for-byte equivalent records (same values in every field).
 *   3. Quarantine non-canonical service casing — never normalise or reattribute it.
 *   4. Quarantine unresolved same-date/same-service conflicts rather than picking one.
 *   5. Leave gaps in the expected service-day grid; never interpolate.
 *   6. Flag null latency and negative cost field-wise while retaining the rest of the row.
 */
export function reconcileUsage(input: unknown): ReconciledDataset {
  if (!Array.isArray(input)) {
    throw new Error("Usage data must be a JSON array.");
  }

  const rawRows = input.length;
  const validated: IndexedRow[] = [];
  const quarantined: QuarantinedRecord[] = [];

  input.forEach((value, index) => {
    const rawIndex = index + 1;
    const result = validateUsageRow(value);
    if (result.ok) {
      validated.push({ rawIndex, row: result.row });
    } else {
      quarantined.push({
        rawIndex,
        reason: "invalid_schema",
        detail: result.reason,
        row: isRecord(value) ? (value as unknown as RawUsageRow) : null,
      });
    }
  });

  // 1. Exact dedup: only identical full records collapse. First occurrence wins.
  const firstByFingerprint = new Map<string, IndexedRow>();
  const duplicates: DuplicateRecord[] = [];
  const exactUnique: IndexedRow[] = [];

  for (const item of validated) {
    const key = fingerprint(item.row);
    const first = firstByFingerprint.get(key);
    if (first) {
      duplicates.push({
        rawIndex: item.rawIndex,
        duplicateOfRawIndex: first.rawIndex,
        row: item.row,
      });
    } else {
      firstByFingerprint.set(key, item);
      exactUnique.push(item);
    }
  }

  // Canonical services are the lowercase identifiers supplied in the file.
  const canonicalServices = [
    ...new Set(
      exactUnique
        .map((item) => item.row.service)
        .filter((service) => service === service.toLowerCase()),
    ),
  ].sort((a, b) => a.localeCompare(b));
  const canonicalSet = new Set(canonicalServices);
  const canonicalDateService = new Set(
    exactUnique
      .filter((item) => canonicalSet.has(item.row.service))
      .map((item) => `${item.row.date}|${item.row.service}`),
  );

  // 2. Quarantine casing variants before grouping. Never merge or reassign.
  const canonicalRows: IndexedRow[] = [];
  for (const item of exactUnique) {
    const { service, date } = item.row;
    if (canonicalSet.has(service) && service === service.toLowerCase()) {
      canonicalRows.push(item);
      continue;
    }

    const lowered = service.toLowerCase();
    const hasCanonicalPeer = canonicalDateService.has(`${date}|${lowered}`);
    const reason = hasCanonicalPeer ? "case_conflict" : "non_canonical_service";
    quarantined.push({
      rawIndex: item.rawIndex,
      reason,
      detail: hasCanonicalPeer
        ? `"${service}" uses a non-canonical casing of "${lowered}" and conflicts with the canonical "${lowered}" record on ${date}. Quarantined without merging or reattribution.`
        : `"${service}" is not a canonical lowercase service identifier. Quarantined rather than normalised.`,
      row: item.row,
    });
  }

  // 3. Non-identical rows on the same canonical date + service cannot be resolved safely.
  const groups = new Map<string, IndexedRow[]>();
  for (const item of canonicalRows) {
    const key = `${item.row.date}|${item.row.service}`;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }

  const cleanItems: IndexedRow[] = [];
  for (const group of groups.values()) {
    if (group.length === 1) {
      cleanItems.push(group[0]!);
      continue;
    }
    for (const item of group) {
      quarantined.push({
        rawIndex: item.rawIndex,
        reason: "key_conflict",
        detail: `${group.length} non-identical records exist for ${item.row.service} on ${item.row.date}. All were quarantined rather than choosing one.`,
        row: item.row,
      });
    }
  }

  cleanItems.sort(
    (a, b) =>
      a.row.date.localeCompare(b.row.date) ||
      a.row.service.localeCompare(b.row.service) ||
      a.rawIndex - b.rawIndex,
  );

  const rows: CleanUsageRow[] = cleanItems.map((item) => ({
    ...item.row,
    rawIndex: item.rawIndex,
  }));

  const dates = [...new Set(rows.map((row) => row.date))].sort((a, b) => a.localeCompare(b));

  // Track service regions, including any inconsistency as a failed check.
  const regionsByService = new Map<string, Set<string>>();
  for (const row of rows) {
    const set = regionsByService.get(row.service) ?? new Set<string>();
    set.add(row.region);
    regionsByService.set(row.service, set);
  }

  const regions: Record<string, string> = {};
  for (const service of canonicalServices) {
    const set = regionsByService.get(service);
    if (set && set.size > 0) regions[service] = [...set].sort()[0]!;
  }
  const regionConsistent = [...regionsByService.values()].every((set) => set.size === 1);

  const cleanKeys = new Set(rows.map((row) => `${row.date}|${row.service}`));
  const missing: MissingServiceDay[] = [];
  for (const date of dates) {
    for (const service of canonicalServices) {
      if (!cleanKeys.has(`${date}|${service}`)) {
        missing.push({
          date,
          service,
          region: regions[service] ?? null,
          detail: `No clean record for ${service} on ${date}. Left missing; no interpolation or reattribution.`,
        });
      }
    }
  }

  const p95: P95Exclusion[] = rows
    .filter((row) => row.p95_ms === null)
    .map((row) => ({
      rawIndex: row.rawIndex,
      date: row.date,
      service: row.service,
      value: null,
      treatment: "Excluded from latency summaries only; the row remains in traffic, error and cost totals.",
    }));

  const cost: CostExclusion[] = rows
    .filter((row) => row.cost_usd < 0)
    .map((row) => ({
      rawIndex: row.rawIndex,
      date: row.date,
      service: row.service,
      value: row.cost_usd,
      treatment: "Excluded from cost totals only; the row remains in traffic, error and latency totals.",
    }));

  const expectedServiceDays = dates.length * canonicalServices.length;
  const invalidSchemaCount = quarantined.filter((item) => item.reason === "invalid_schema").length;
  const reconciledRaw = rows.length + duplicates.length + quarantined.length === rawRows;
  const reconciledGrid = rows.length + missing.length === expectedServiceDays;

  // Keep quarantine output in source order for predictable display and tests.
  quarantined.sort((a, b) => a.rawIndex - b.rawIndex);
  duplicates.sort((a, b) => a.rawIndex - b.rawIndex);

  const quality: DataQuality = {
    counts: {
      rawRows,
      cleanRows: rows.length,
      exactDuplicatesRemoved: duplicates.length,
      quarantinedRows: quarantined.length,
      missingServiceDays: missing.length,
      expectedServiceDays,
      dates: dates.length,
      services: canonicalServices.length,
      p95NullExcludedFieldWise: p95.length,
      negativeCostExcludedFieldWise: cost.length,
      p95ObservedRows: rows.length - p95.length,
      costObservedRows: rows.length - cost.length,
      anomaliesLogged: duplicates.length + quarantined.length + missing.length + p95.length + cost.length,
    },
    duplicates,
    quarantined,
    missing,
    fieldExclusions: { p95, cost },
    checks: [
      {
        name: "Schema & value ranges",
        passed: invalidSchemaCount === 0,
        detail:
          invalidSchemaCount === 0
            ? `${validated.length} of ${rawRows} raw rows passed field, date and range checks.`
            : `${invalidSchemaCount} of ${rawRows} raw rows failed validation and were quarantined.`,
      },
      {
        name: "Region consistency",
        passed: regionConsistent,
        detail: regionConsistent
          ? "Each canonical service resolves to a single region."
          : "At least one service appears with more than one region.",
      },
      {
        name: "Row reconciliation",
        passed: reconciledRaw,
        detail: `${rows.length} clean + ${duplicates.length} exact duplicate${duplicates.length === 1 ? "" : "s"} + ${quarantined.length} quarantined = ${rawRows} raw rows.`,
      },
      {
        name: "Service-day grid",
        passed: reconciledGrid,
        detail: `${dates.length} dates × ${canonicalServices.length} services = ${expectedServiceDays} expected; ${rows.length} clean + ${missing.length} missing.`,
      },
    ],
  };

  return {
    rows,
    dates,
    services: canonicalServices,
    regions,
    range: {
      from: dates[0] ?? "",
      to: dates[dates.length - 1] ?? "",
      days: dates.length,
    },
    quality,
  };
}

export function loadUsageData(parsedJson: unknown): ReconciledDataset {
  return reconcileUsage(parsedJson);
}
