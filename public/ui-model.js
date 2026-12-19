/* First Ten — pure view-model helpers.
   Shared by public/app.js and the node:test frontend regression coverage. */

export const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const NUMBER_WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];

const TENS_WORDS = [
  "",
  "",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
];

export function parseIso(iso) {
  const [year, month, day] = String(iso).split("-").map(Number);
  return { year, month, day };
}

export function numberWord(value, capitalize = false) {
  const n = Number(value);
  let word;
  if (Number.isInteger(n) && n >= 0 && n < 20) word = NUMBER_WORDS[n];
  else if (Number.isInteger(n) && n >= 20 && n < 100) {
    const tens = Math.floor(n / 10);
    const ones = n % 10;
    word = `${TENS_WORDS[tens]}${ones ? `-${NUMBER_WORDS[ones]}` : ""}`;
  } else {
    word = String(value);
  }
  return capitalize ? word.charAt(0).toUpperCase() + word.slice(1) : word;
}

export function plural(count, singular, pluralForm = `${singular}s`) {
  return count === 1 ? singular : pluralForm;
}

function withCommas(integerString) {
  return integerString.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function fmtInt(value) {
  return withCommas(String(Math.round(Number(value))));
}

export function fmtFixed(value, digits) {
  const fixed = Number(value).toFixed(digits);
  const [whole, fraction] = fixed.split(".");
  const grouped = withCommas(whole.replace("-", ""));
  return `${fixed.startsWith("-") ? "−" : ""}${grouped}${fraction ? `.${fraction}` : ""}`;
}

export function fmtRate(pct) {
  if (pct === null || pct === undefined) return "—";
  return `${Number(pct).toFixed(2)}%`;
}

export function fmtMsNumber(value) {
  if (value === null || value === undefined) return "—";
  const number = Number(value);
  return Number.isInteger(number) ? fmtInt(number) : fmtFixed(number, 1);
}

export function fmtUsd(value) {
  if (value === null || value === undefined) return "—";
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  const sign = number < 0 ? "−" : "";
  return `${sign}$${fmtFixed(Math.abs(number), 2)}`;
}

export function fmtCompact(value) {
  const n = Number(value);
  if (n >= 1_000_000_000) return { value: (n / 1_000_000_000).toFixed(1), unit: "B" };
  if (n >= 1_000_000) {
    const scaled = n / 1_000_000;
    const digits = scaled >= 10 ? 1 : 2;
    return { value: scaled.toFixed(digits), unit: "M" };
  }
  if (n >= 1_000) {
    const scaled = n / 1_000;
    const digits = scaled >= 10 ? 1 : 2;
    return { value: scaled.toFixed(digits), unit: "K" };
  }
  return { value: fmtInt(n), unit: "" };
}

export function fmtLongRange(from, to) {
  const a = parseIso(from);
  const b = parseIso(to);
  if (a.year === b.year && a.month === b.month) {
    if (a.day === b.day) return `${a.day} ${MONTHS_LONG[a.month - 1]} ${a.year}`;
    return `${a.day}–${b.day} ${MONTHS_LONG[a.month - 1]} ${a.year}`;
  }
  if (a.year === b.year) {
    return `${a.day} ${MONTHS_LONG[a.month - 1]} – ${b.day} ${MONTHS_LONG[b.month - 1]} ${a.year}`;
  }
  return `${a.day} ${MONTHS_LONG[a.month - 1]} ${a.year} – ${b.day} ${MONTHS_LONG[b.month - 1]} ${b.year}`;
}

function dollarsHtml(value) {
  const number = Number(value);
  const cost = Number.isFinite(number) ? number : 0;
  const whole = Math.floor(cost + 1e-9);
  const cents = Math.round((cost - whole) * 100);
  return `$${fmtInt(whole)}<span class="unit">.${String(cents).padStart(2, "0")}</span>`;
}

/** Snapshot metrics: "—" only when a metric has no observations; real zeros stay numeric. */
export function summaryDisplay(summary, totalServices) {
  if (summary.servicesInView === 0) {
    return {
      errorRateHtml: "—",
      errorRateNote: "No services in view",
      requestsHtml: "—",
      requestsNote: "No services in view",
      costHtml: "—",
      costNote: "No services in view",
    };
  }

  const records = Number(summary.recordsIncluded);
  const hasRecords = records > 0;
  const rateAvailable =
    summary.weightedErrorRatePct !== null && summary.weightedErrorRatePct !== undefined;
  const errorRateHtml = rateAvailable
    ? `${Number(summary.weightedErrorRatePct).toFixed(2)}<span class="unit">%</span>`
    : "—";
  const errorRateNote = hasRecords
    ? `${fmtInt(summary.errors)} errors ÷ ${fmtInt(summary.requests)} requests`
    : "No clean records in this view";

  let requestsHtml = "—";
  if (hasRecords) {
    const compact = fmtCompact(summary.requests);
    requestsHtml = `${compact.value}${
      compact.unit ? `<span class="unit">${compact.unit}</span>` : ""
    }`;
  }
  const requestsNote = hasRecords
    ? `${fmtInt(summary.requests)} requests · ${summary.servicesInView} of ${totalServices} services · ${records} clean ${plural(records, "record")}`
    : `${summary.servicesInView} of ${totalServices} services · no clean records in this date range`;

  const costObservedRows = Number(summary.costObservedRows);
  const costAvailable = costObservedRows > 0;
  const costHtml = costAvailable ? dollarsHtml(summary.observedCostUsd) : "—";
  let costNote;
  if (summary.costExcludedRows > 0) {
    costNote = `${summary.costExcludedRows} negative ${plural(summary.costExcludedRows, "reading")} excluded field-wise · ${costObservedRows} of ${records} rows counted`;
  } else if (!hasRecords) {
    costNote = "No clean records in this view";
  } else if (!costAvailable) {
    costNote = "No valid cost readings in this view";
  } else {
    costNote = `${costObservedRows} valid cost ${plural(costObservedRows, "reading")} · non-negative cost only`;
  }

  return { errorRateHtml, errorRateNote, requestsHtml, requestsNote, costHtml, costNote };
}

/** Scorecard row cells: distinguish missing observations from genuine zeros. */
export function serviceRowDisplay(service) {
  const observed = Number(service.daysObserved) > 0;
  const costObserved = Number(service.costObservedRows) > 0;
  return {
    requests: observed ? fmtInt(service.requests) : "—",
    rate: fmtRate(service.weightedErrorRatePct),
    p95: fmtMsNumber(service.medianDailyP95Ms),
    cost: costObserved ? fmtUsd(service.observedCostUsd) : "—",
  };
}

export function formatServicesHeading(count) {
  const numeric = Number(count);
  const n = Number.isFinite(numeric) ? Math.max(0, numeric) : 0;
  return `${numberWord(n, true)} ${plural(n, "service")}, one view.`;
}

/** Query string for the applied filters, omitting dataset defaults. */
export function filtersToSearch(filters, dataset) {
  const params = new URLSearchParams();
  if (filters.from !== dataset.from) params.set("from", filters.from);
  if (filters.to !== dataset.to) params.set("to", filters.to);
  if (filters.service !== "all") params.set("service", filters.service);
  if (filters.q) params.set("q", filters.q);
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function isIsoCalendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** Client-side preflight for an obviously inverted shared date range (avoids a doomed request). */
export function repairInvertedDateRange(params) {
  const from = params.get("from");
  const to = params.get("to");
  if (!from || !to || !isIsoCalendarDate(from) || !isIsoCalendarDate(to)) return null;
  if (from <= to) return null;
  return applyInvalidFilterFallback(params, "from", "`from` must be on or before `to`.");
}

/**
 * Remove or repair only the filter the API rejected from a shared-link URL.
 * Valid service/search/date filters in `params` are left in place.
 */
export function applyInvalidFilterFallback(params, field, errorMessage = "") {
  if (field === "from" || field === "to") {
    if (!params.has("from") && !params.has("to")) return null;
    const from = params.get("from");
    const to = params.get("to");
    params.delete("from");
    params.delete("to");
    const inverted = errorMessage
      ? /on or before/i.test(errorMessage)
      : Boolean(from && to && from > to);
    return { kind: "dates", inverted };
  }

  if (field === "service") {
    if (!params.has("service")) return null;
    const value = params.get("service") ?? "";
    params.delete("service");
    return { kind: "service", value };
  }

  if (field === "q") {
    if (!params.has("q")) return null;
    const value = params.get("q") ?? "";
    if (value.length > 64) {
      params.set("q", value.slice(0, 64));
      return { kind: "q-truncated" };
    }
    params.delete("q");
    return { kind: "q-removed" };
  }

  return null;
}

function joinKept(items) {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0];
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** Human-readable explanation shown above the dashboard after a shared-link fallback. */
export function urlFallbackMessage(steps, filters, dataset) {
  const parts = [];
  for (const step of steps) {
    if (step.kind === "dates") {
      parts.push(
        step.inverted
          ? `This shared link’s date range was inverted (start date after end date), so the dates were reset to ${fmtLongRange(dataset.from, dataset.to)}.`
          : `This shared link’s date range was invalid, so the dates were reset to ${fmtLongRange(dataset.from, dataset.to)}.`,
      );
    } else if (step.kind === "service") {
      parts.push(`Unknown service “${step.value}” was removed from the shared link.`);
    } else if (step.kind === "q-truncated") {
      parts.push("The search text was trimmed to 64 characters.");
    } else if (step.kind === "q-removed") {
      parts.push("The invalid search text was removed from the shared link.");
    }
  }

  const datesReset = steps.some((step) => step.kind === "dates");
  const serviceRemoved = steps.some((step) => step.kind === "service");
  const qRemoved = steps.some((step) => step.kind === "q-removed");
  const qTruncated = steps.some((step) => step.kind === "q-truncated");
  const kept = [];
  if (!datesReset && (filters.from !== dataset.from || filters.to !== dataset.to)) {
    kept.push(`date range ${fmtLongRange(filters.from, filters.to)}`);
  }
  if (filters.service !== "all" && !serviceRemoved) {
    kept.push(`service filter ${filters.service}`);
  }
  if (filters.q && !qRemoved) {
    kept.push(qTruncated ? "the trimmed search text" : `search “${filters.q}”`);
  }
  parts.push(kept.length > 0 ? `Kept ${joinKept(kept)}.` : "The default view is shown.");
  return parts.join(" ");
}
