import type { CleanUsageRow, DataQuality, ReconciledDataset } from "./usage.js";
import { eachDate, isIsoDate } from "./dates.js";

export const MAX_WINDOW_DAYS = 7;
export const MIN_WINDOW_DAYS = 4;
export const SIGNAL_THRESHOLDS = {
  errorRateDeltaPp: 0.25,
  errorRateRatio: 1.5,
  p95Ratio: 1.5,
  p95DeltaMs: 25,
} as const;

export const DEFINITIONS = {
  weightedErrorRate: "Sum of errors divided by sum of requests.",
  medianDailyP95:
    "Median of available daily p95_ms readings. It is not a pooled percentile and daily summaries cannot reconstruct one.",
  observedCost: "Sum of non-negative cost_usd readings; negative costs are excluded field-wise.",
  observationCounts:
    "Requests, errors and observed cost are additive sums over observed rows only. requestsObservedRows, errorsObservedRows and costObservedRows give the contributing row counts so a zero sum with no observations is not confused with a measured zero. Missing service-days are omitted, never treated as zero.",
  signalRule:
    "Deterioration is flagged when weighted error rate rises by at least 0.25 pp and 1.5×, or when median daily p95 rises by at least 25 ms and 1.5×, between equal windows at the end of the selected range.",
} as const;

export interface DashboardFilters {
  from: string;
  to: string;
  service: string;
  q: string;
}

export interface DailyPoint {
  date: string;
  observed: boolean;
  requests: number | null;
  errors: number | null;
  errorRatePct: number | null;
  p95Ms: number | null;
  costUsd: number | null;
  costExcluded: boolean;
}

export interface ServiceSummary {
  service: string;
  region: string;
  daysInRange: number;
  daysObserved: number;
  missingDates: string[];
  requests: number;
  errors: number;
  requestsObservedRows: number;
  errorsObservedRows: number;
  weightedErrorRatePct: number | null;
  medianDailyP95Ms: number | null;
  p95ObservedDays: number;
  p95ExcludedDays: number;
  observedCostUsd: number;
  costObservedRows: number;
  costExcludedRows: number;
  daily: DailyPoint[];
}

export interface WindowSideStats {
  from: string;
  to: string;
  observedDays: number;
  requests: number;
  errors: number;
  weightedErrorRatePct: number | null;
  medianDailyP95Ms: number | null;
  p95ObservedDays: number;
}

export interface ServiceComparison {
  service: string;
  region: string;
  comparable: boolean;
  reason: string | null;
  errorSignal: boolean;
  latencySignal: boolean;
  deteriorating: boolean;
  score: number;
  prior: WindowSideStats;
  recent: WindowSideStats;
  errorRateDeltaPp: number | null;
  errorRateRatio: number | null;
  errorsRatio: number | null;
  requestsChangePct: number | null;
  excessErrorsAtPriorRate: number;
  p95DeltaMs: number | null;
  p95Ratio: number | null;
  breadth: {
    recentErrorRateDays: number;
    abovePriorMaxErrorRateDays: number;
    recentP95Days: number;
    abovePriorMedianP95Days: number;
    abovePriorMaxP95Days: number;
    allRecentErrorRatesAbovePriorMax: boolean | null;
    allRecentP95AbovePriorMax: boolean | null;
  };
  daily: DailyPoint[];
}

export interface SignalWindow {
  days: number;
  priorFrom: string;
  priorTo: string;
  recentFrom: string;
  recentTo: string;
  minObservedDays: number;
}

export interface SignalScope {
  servicesInView: number;
  servicesCompared: number;
  skipped: Array<{ service: string; reason: string }>;
}

export interface Signal {
  status: "deteriorating" | "steady" | "insufficient_data" | "no_services";
  reason: string | null;
  scope: SignalScope;
  window: SignalWindow | null;
  thresholds: typeof SIGNAL_THRESHOLDS;
  service: ServiceComparison | null;
}

export interface Summary {
  servicesInView: number;
  days: number;
  recordsIncluded: number;
  requests: number;
  errors: number;
  requestsObservedRows: number;
  errorsObservedRows: number;
  weightedErrorRatePct: number | null;
  observedCostUsd: number;
  p95ObservedRows: number;
  p95ExcludedRows: number;
  costObservedRows: number;
  costExcludedRows: number;
}

export interface DashboardResponse {
  meta: {
    title: string;
    dataset: {
      from: string;
      to: string;
      days: number;
      services: string[];
      regions: Record<string, string>;
      rawRows: number;
      cleanRows: number;
    };
    filters: DashboardFilters;
    definitions: typeof DEFINITIONS;
  };
  summary: Summary;
  signal: Signal;
  services: ServiceSummary[];
  dataQuality: DataQuality;
}

export class FilterError extends Error {
  readonly field: string;

  constructor(field: string, message: string) {
    super(message);
    this.name = "FilterError";
    this.field = field;
  }
}

export interface RawFilterInput {
  from?: string | null;
  to?: string | null;
  service?: string | null;
  q?: string | null;
}

export function parseDashboardFilters(
  input: RawFilterInput,
  dataset: ReconciledDataset,
): DashboardFilters {
  const from = (input.from ?? "").trim() || dataset.range.from;
  const to = (input.to ?? "").trim() || dataset.range.to;

  if (!isIsoDate(from)) {
    throw new FilterError("from", "`from` must be a real date in YYYY-MM-DD format.");
  }
  if (!isIsoDate(to)) {
    throw new FilterError("to", "`to` must be a real date in YYYY-MM-DD format.");
  }
  if (from < dataset.range.from || from > dataset.range.to) {
    throw new FilterError(
      "from",
      `\`from\` must fall between ${dataset.range.from} and ${dataset.range.to}.`,
    );
  }
  if (to < dataset.range.from || to > dataset.range.to) {
    throw new FilterError(
      "to",
      `\`to\` must fall between ${dataset.range.from} and ${dataset.range.to}.`,
    );
  }
  if (from > to) {
    throw new FilterError("from", "`from` must be on or before `to`.");
  }

  const service = (input.service ?? "").trim() || "all";
  if (service !== "all" && !dataset.services.includes(service)) {
    throw new FilterError(
      "service",
      `Unknown service "${service}". Use "all" or one of: ${dataset.services.join(", ")}.`,
    );
  }

  const q = (input.q ?? "").trim();
  if (q.length > 64) {
    throw new FilterError("q", "`q` must be 64 characters or fewer.");
  }

  return { from, to, service, q };
}

export function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  const rounded = Math.round((value + Math.sign(value) * Number.EPSILON) * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function percentileMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle]!;
  return (sorted[middle - 1]! + sorted[middle]!) / 2;
}

interface Totals {
  requests: number;
  errors: number;
  requestsObservedRows: number;
  errorsObservedRows: number;
  weightedErrorRatePct: number | null;
  medianDailyP95Ms: number | null;
  p95ObservedDays: number;
  p95ExcludedDays: number;
  observedCostUsd: number;
  costObservedRows: number;
  costExcludedRows: number;
}

function computeTotals(rows: CleanUsageRow[]): Totals {
  let requests = 0;
  let errors = 0;
  let requestsObservedRows = 0;
  let errorsObservedRows = 0;
  let costSum = 0;
  let costObservedRows = 0;
  let costExcludedRows = 0;
  const p95Values: number[] = [];

  for (const row of rows) {
    requests += row.requests;
    errors += row.errors;
    requestsObservedRows += 1;
    errorsObservedRows += 1;
    if (row.p95_ms !== null) p95Values.push(row.p95_ms);
    if (row.cost_usd >= 0) {
      costSum += row.cost_usd;
      costObservedRows += 1;
    } else {
      costExcludedRows += 1;
    }
  }

  const median = percentileMedian(p95Values);

  return {
    requests,
    errors,
    requestsObservedRows,
    errorsObservedRows,
    weightedErrorRatePct: requests > 0 ? round((errors / requests) * 100, 4) : null,
    medianDailyP95Ms: median === null ? null : round(median, 2),
    p95ObservedDays: p95Values.length,
    p95ExcludedDays: rows.length - p95Values.length,
    observedCostUsd: round(costSum, 2),
    costObservedRows,
    costExcludedRows,
  };
}

function buildDaily(
  dates: string[],
  rowByDate: Map<string, CleanUsageRow>,
): DailyPoint[] {
  return dates.map((date) => {
    const row = rowByDate.get(date);
    if (!row) {
      return {
        date,
        observed: false,
        requests: null,
        errors: null,
        errorRatePct: null,
        p95Ms: null,
        costUsd: null,
        costExcluded: false,
      };
    }
    return {
      date,
      observed: true,
      requests: row.requests,
      errors: row.errors,
      errorRatePct: row.requests > 0 ? round((row.errors / row.requests) * 100, 4) : null,
      p95Ms: row.p95_ms,
      costUsd: row.cost_usd >= 0 ? round(row.cost_usd, 2) : null,
      costExcluded: row.cost_usd < 0,
    };
  });
}

function windowSide(
  rows: CleanUsageRow[],
  from: string,
  to: string,
): WindowSideStats {
  const totals = computeTotals(rows);
  return {
    from,
    to,
    observedDays: rows.length,
    requests: totals.requests,
    errors: totals.errors,
    weightedErrorRatePct: totals.weightedErrorRatePct,
    medianDailyP95Ms: totals.medianDailyP95Ms,
    p95ObservedDays: totals.p95ObservedDays,
  };
}

interface WindowDefinition {
  days: number;
  minObservedDays: number;
  priorDates: string[];
  recentDates: string[];
  priorFrom: string;
  priorTo: string;
  recentFrom: string;
  recentTo: string;
}

function defineWindow(rangeDates: string[]): WindowDefinition | null {
  if (rangeDates.length < MIN_WINDOW_DAYS * 2) return null;

  const days = Math.min(MAX_WINDOW_DAYS, Math.floor(rangeDates.length / 2));
  const recentDates = rangeDates.slice(-days);
  const priorDates = rangeDates.slice(-days * 2, -days);
  const priorFrom = priorDates[0]!;
  const priorTo = priorDates[priorDates.length - 1]!;
  const recentFrom = recentDates[0]!;
  const recentTo = recentDates[recentDates.length - 1]!;

  return {
    days,
    minObservedDays: Math.max(2, Math.ceil(days / 2)),
    priorDates,
    recentDates,
    priorFrom,
    priorTo,
    recentFrom,
    recentTo,
  };
}

function compareService(
  service: string,
  region: string,
  serviceRows: CleanUsageRow[],
  window: WindowDefinition,
  daily: DailyPoint[],
): ServiceComparison {
  const priorSet = new Set(window.priorDates);
  const recentSet = new Set(window.recentDates);
  const priorRows = serviceRows.filter((row) => priorSet.has(row.date));
  const recentRows = serviceRows.filter((row) => recentSet.has(row.date));

  const prior = windowSide(priorRows, window.priorFrom, window.priorTo);
  const recent = windowSide(recentRows, window.recentFrom, window.recentTo);

  const priorP95Values = priorRows
    .map((row) => row.p95_ms)
    .filter((value): value is number => value !== null);
  const recentP95Values = recentRows
    .map((row) => row.p95_ms)
    .filter((value): value is number => value !== null);
  const priorP95Median = percentileMedian(priorP95Values);
  const recentP95Median = percentileMedian(recentP95Values);

  const priorRateRows = priorRows.filter((row) => row.requests > 0);
  const recentRateRows = recentRows.filter((row) => row.requests > 0);
  const priorRates = priorRateRows.map((row) => row.errors / row.requests);
  const recentRates = recentRateRows.map((row) => row.errors / row.requests);
  const priorMaxRate = priorRates.length > 0 ? Math.max(...priorRates) : null;
  const priorMaxP95 = priorP95Values.length > 0 ? Math.max(...priorP95Values) : null;

  const abovePriorMaxErrorRateDays =
    priorMaxRate === null
      ? 0
      : recentRates.filter((rate) => rate > priorMaxRate).length;
  const abovePriorMedianP95Days =
    priorP95Median === null
      ? 0
      : recentP95Values.filter((value) => value > priorP95Median).length;
  const abovePriorMaxP95Days =
    priorMaxP95 === null
      ? 0
      : recentP95Values.filter((value) => value > priorMaxP95).length;

  const breadth = {
    recentErrorRateDays: recentRates.length,
    abovePriorMaxErrorRateDays,
    recentP95Days: recentP95Values.length,
    abovePriorMedianP95Days,
    abovePriorMaxP95Days,
    allRecentErrorRatesAbovePriorMax:
      recentRates.length > 0 && priorMaxRate !== null
        ? abovePriorMaxErrorRateDays === recentRates.length
        : null,
    allRecentP95AbovePriorMax:
      recentP95Values.length > 0 && priorMaxP95 !== null
        ? abovePriorMaxP95Days === recentP95Values.length
        : null,
  };

  const comparable =
    priorRows.length >= window.minObservedDays &&
    recentRows.length >= window.minObservedDays &&
    prior.requests > 0 &&
    recent.requests > 0;

  if (!comparable) {
    return {
      service,
      region,
      comparable: false,
      reason: `Needs at least ${window.minObservedDays} observed day${window.minObservedDays === 1 ? "" : "s"} in each ${window.days}-day window (prior ${priorRows.length}, recent ${recentRows.length}).`,
      errorSignal: false,
      latencySignal: false,
      deteriorating: false,
      score: 0,
      prior,
      recent,
      errorRateDeltaPp: null,
      errorRateRatio: null,
      errorsRatio: null,
      requestsChangePct: null,
      excessErrorsAtPriorRate: 0,
      p95DeltaMs: null,
      p95Ratio: null,
      breadth,
      daily,
    };
  }

  const priorRate = prior.errors / prior.requests;
  const recentRate = recent.errors / recent.requests;
  const rawErrorRatio = priorRate > 0 ? recentRate / priorRate : null;
  const rawErrorsRatio = prior.errors > 0 ? recent.errors / prior.errors : null;
  const rawRequestChange = (recent.requests / prior.requests - 1) * 100;
  const errorRateDeltaPp = round((recentRate - priorRate) * 100, 4);
  const errorRateRatio = rawErrorRatio === null ? null : round(rawErrorRatio, 3);
  const errorsRatio = rawErrorsRatio === null ? null : round(rawErrorsRatio, 3);
  const requestsChangePct = round(rawRequestChange, 2);

  const excessErrorsAtPriorRate = Math.max(
    0,
    Math.round(recent.errors - recent.requests * priorRate),
  );

  const p95Comparable =
    priorP95Values.length >= window.minObservedDays &&
    recentP95Values.length >= window.minObservedDays &&
    priorP95Median !== null &&
    recentP95Median !== null;

  const rawP95Ratio =
    p95Comparable && priorP95Median > 0 ? recentP95Median / priorP95Median : null;
  const rawP95Delta = p95Comparable ? recentP95Median - priorP95Median : null;
  const p95DeltaMs = rawP95Delta === null ? null : round(rawP95Delta, 2);
  const p95Ratio = rawP95Ratio === null ? null : round(rawP95Ratio, 3);

  const errorSignal =
    (recentRate - priorRate) * 100 >= SIGNAL_THRESHOLDS.errorRateDeltaPp &&
    (priorRate === 0
      ? recentRate > 0
      : rawErrorRatio !== null && rawErrorRatio >= SIGNAL_THRESHOLDS.errorRateRatio);

  const latencySignal =
    rawP95Ratio !== null &&
    rawP95Delta !== null &&
    rawP95Ratio >= SIGNAL_THRESHOLDS.p95Ratio &&
    rawP95Delta >= SIGNAL_THRESHOLDS.p95DeltaMs;

  let score = 0;
  if (errorSignal) score = Math.max(score, rawErrorRatio ?? 99);
  if (latencySignal) score = Math.max(score, rawP95Ratio ?? 0);
  if (score === 0) {
    // Used only to order services that are not flagged (e.g. "largest relative move").
    const errorMovement = rawErrorRatio ?? (recentRate > 0 ? 99 : 1);
    const p95Movement = rawP95Ratio ?? 1;
    score = Math.max(errorMovement, p95Movement, 1);
  }

  return {
    service,
    region,
    comparable: true,
    reason: null,
    errorSignal,
    latencySignal,
    deteriorating: errorSignal || latencySignal,
    score: round(score, 4),
    prior,
    recent,
    errorRateDeltaPp,
    errorRateRatio,
    errorsRatio,
    requestsChangePct,
    excessErrorsAtPriorRate,
    p95DeltaMs,
    p95Ratio,
    breadth,
    daily,
  };
}

function compareCandidates(a: ServiceComparison, b: ServiceComparison): number {
  if (a.deteriorating !== b.deteriorating) return a.deteriorating ? -1 : 1;
  if (b.score !== a.score) return b.score - a.score;
  if (b.excessErrorsAtPriorRate !== a.excessErrorsAtPriorRate) {
    return b.excessErrorsAtPriorRate - a.excessErrorsAtPriorRate;
  }
  return a.service.localeCompare(b.service);
}

export function buildDashboard(
  dataset: ReconciledDataset,
  filters: DashboardFilters,
): DashboardResponse {
  const rangeDates = eachDate(filters.from, filters.to);
  const query = filters.q.toLowerCase();

  const servicesInScope = dataset.services.filter((service) => {
    if (filters.service !== "all" && service !== filters.service) return false;
    if (query.length === 0) return true;
    const haystack = `${service} ${dataset.regions[service] ?? ""}`.toLowerCase();
    return haystack.includes(query);
  });

  const scopeSet = new Set(servicesInScope);
  const rowsInRange = dataset.rows.filter(
    (row) =>
      row.date >= filters.from &&
      row.date <= filters.to &&
      scopeSet.has(row.service),
  );

  const rowsByService = new Map<string, CleanUsageRow[]>();
  for (const row of rowsInRange) {
    const list = rowsByService.get(row.service);
    if (list) list.push(row);
    else rowsByService.set(row.service, [row]);
  }

  const summaryTotals = computeTotals(rowsInRange);

  const dailyByService = new Map<string, DailyPoint[]>();
  const rawSummaries: Array<{ summary: ServiceSummary; rawRate: number }> = [];

  for (const service of servicesInScope) {
    const serviceRows = rowsByService.get(service) ?? [];
    const region = dataset.regions[service] ?? "unknown";
    const rowByDate = new Map(serviceRows.map((row) => [row.date, row]));
    const daily = buildDaily(rangeDates, rowByDate);
    dailyByService.set(service, daily);

    const totals = computeTotals(serviceRows);
    const missingDates = rangeDates.filter((date) => !rowByDate.has(date));
    const rawRate =
      totals.requests > 0 && totals.weightedErrorRatePct !== null
        ? totals.errors / totals.requests
        : -1;

    rawSummaries.push({
      rawRate,
      summary: {
        service,
        region,
        daysInRange: rangeDates.length,
        daysObserved: serviceRows.length,
        missingDates,
        requests: totals.requests,
        errors: totals.errors,
        requestsObservedRows: totals.requestsObservedRows,
        errorsObservedRows: totals.errorsObservedRows,
        weightedErrorRatePct: totals.weightedErrorRatePct,
        medianDailyP95Ms: totals.medianDailyP95Ms,
        p95ObservedDays: totals.p95ObservedDays,
        p95ExcludedDays: totals.p95ExcludedDays,
        observedCostUsd: totals.observedCostUsd,
        costObservedRows: totals.costObservedRows,
        costExcludedRows: totals.costExcludedRows,
        daily,
      },
    });
  }

  // Highest weighted error rate first; ties resolve alphabetically.
  rawSummaries.sort(
    (a, b) => b.rawRate - a.rawRate || a.summary.service.localeCompare(b.summary.service),
  );
  const services = rawSummaries.map((item) => item.summary);

  const windowDefinition = defineWindow(rangeDates);
  const windowPayload: SignalWindow | null = windowDefinition
    ? {
        days: windowDefinition.days,
        priorFrom: windowDefinition.priorFrom,
        priorTo: windowDefinition.priorTo,
        recentFrom: windowDefinition.recentFrom,
        recentTo: windowDefinition.recentTo,
        minObservedDays: windowDefinition.minObservedDays,
      }
    : null;

  const signalBase = {
    thresholds: SIGNAL_THRESHOLDS,
  };

  let signal: Signal;

  if (servicesInScope.length === 0) {
    signal = {
      ...signalBase,
      status: "no_services",
      reason: "No services match the current filters.",
      scope: { servicesInView: 0, servicesCompared: 0, skipped: [] },
      window: windowPayload,
      service: null,
    };
  } else if (!windowDefinition) {
    signal = {
      ...signalBase,
      status: "insufficient_data",
      reason: `Select at least ${MIN_WINDOW_DAYS * 2} calendar days to compare two equal windows of at least ${MIN_WINDOW_DAYS} days each.`,
      scope: { servicesInView: servicesInScope.length, servicesCompared: 0, skipped: [] },
      window: null,
      service: null,
    };
  } else {
    const comparisons = servicesInScope.map((service) => {
      const serviceRows = rowsByService.get(service) ?? [];
      return compareService(
        service,
        dataset.regions[service] ?? "unknown",
        serviceRows,
        windowDefinition,
        dailyByService.get(service) ?? [],
      );
    });

    const skipped = comparisons
      .filter((comparison) => !comparison.comparable)
      .map((comparison) => ({
        service: comparison.service,
        reason: comparison.reason ?? "Insufficient observations.",
      }));

    const comparable = comparisons
      .filter((comparison) => comparison.comparable)
      .sort(compareCandidates);

    if (comparable.length === 0) {
      signal = {
        ...signalBase,
        status: "insufficient_data",
        reason: `None of the selected services has at least ${windowDefinition.minObservedDays} observed days in each ${windowDefinition.days}-day window.`,
        scope: { servicesInView: servicesInScope.length, servicesCompared: 0, skipped },
        window: windowPayload,
        service: null,
      };
    } else {
      const top = comparable[0]!;
      signal = {
        ...signalBase,
        status: top.deteriorating ? "deteriorating" : "steady",
        reason: null,
        scope: {
          servicesInView: servicesInScope.length,
          servicesCompared: comparable.length,
          skipped,
        },
        window: windowPayload,
        service: top,
      };
    }
  }

  return {
    meta: {
      title: "First Ten — Operations morning brief",
      dataset: {
        from: dataset.range.from,
        to: dataset.range.to,
        days: dataset.range.days,
        services: dataset.services,
        regions: dataset.regions,
        rawRows: dataset.quality.counts.rawRows,
        cleanRows: dataset.quality.counts.cleanRows,
      },
      filters,
      definitions: DEFINITIONS,
    },
    summary: {
      servicesInView: servicesInScope.length,
      days: rangeDates.length,
      recordsIncluded: rowsInRange.length,
      requests: summaryTotals.requests,
      errors: summaryTotals.errors,
      requestsObservedRows: summaryTotals.requestsObservedRows,
      errorsObservedRows: summaryTotals.errorsObservedRows,
      weightedErrorRatePct: summaryTotals.weightedErrorRatePct,
      observedCostUsd: summaryTotals.observedCostUsd,
      p95ObservedRows: summaryTotals.p95ObservedDays,
      p95ExcludedRows: summaryTotals.p95ExcludedDays,
      costObservedRows: summaryTotals.costObservedRows,
      costExcludedRows: summaryTotals.costExcludedRows,
    },
    signal,
    services,
    dataQuality: dataset.quality,
  };
}

/** Small exported helper so tests and callers can inspect window boundaries directly. */
export function windowsForRange(from: string, to: string): SignalWindow | null {
  const window = defineWindow(eachDate(from, to));
  if (!window) return null;
  return {
    days: window.days,
    priorFrom: window.priorFrom,
    priorTo: window.priorTo,
    recentFrom: window.recentFrom,
    recentTo: window.recentTo,
    minObservedDays: window.minObservedDays,
  };
}

