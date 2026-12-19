/* First Ten — Operations morning brief
   Vanilla ES module UI. All data comes from GET /api/dashboard. */

const MONTHS_SHORT = [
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
const MONTHS_LONG = [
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
const TENS_WORDS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

const CHART_DESKTOP = {
  mode: "desktop",
  width: 680,
  height: 338,
  xStart: 56,
  xEnd: 660,
  bandTop: 20,
  bandBottom: 300,
  errorTop: 28,
  errorBottom: 146,
  p95Top: 196,
  p95Bottom: 294,
  xLabelY: 320,
};

const CHART_MOBILE = {
  mode: "mobile",
  width: 360,
  height: 332,
  xStart: 44,
  xEnd: 354,
  bandTop: 18,
  bandBottom: 294,
  errorTop: 26,
  errorBottom: 142,
  p95Top: 192,
  p95Bottom: 286,
  xLabelY: 312,
};

function getChartGeometry() {
  return window.matchMedia("(max-width: 600px)").matches ? CHART_MOBILE : CHART_DESKTOP;
}

const els = {
  topbarEdition: document.getElementById("topbar-edition"),
  heroDek: document.getElementById("hero-dek"),
  heroPeriod: document.getElementById("hero-period"),
  heroRecords: document.getElementById("hero-records"),
  heroWindow: document.getElementById("hero-window"),
  form: document.getElementById("filter-form"),
  from: document.getElementById("from"),
  to: document.getElementById("to"),
  service: document.getElementById("service"),
  q: document.getElementById("q"),
  reset: document.getElementById("reset-filters"),
  filterError: document.getElementById("filter-error"),
  dashboard: document.getElementById("dashboard"),
  metricErrorRate: document.getElementById("metric-error-rate"),
  metricErrorNote: document.getElementById("metric-error-note"),
  metricRequests: document.getElementById("metric-requests"),
  metricRequestsNote: document.getElementById("metric-requests-note"),
  metricCost: document.getElementById("metric-cost"),
  metricCostNote: document.getElementById("metric-cost-note"),
  signalStatus: document.getElementById("signal-status"),
  signalRoot: document.getElementById("signal-root"),
  servicesIntro: document.getElementById("services-intro"),
  servicesRoot: document.getElementById("services-root"),
  qualityRoot: document.getElementById("quality-root"),
  liveRegion: document.getElementById("live-region"),
};

const state = {
  payload: null,
  requestSeq: 0,
  debounceTimer: null,
  qualityRendered: false,
  optionsRendered: false,
  chartMode: null,
};

/* --------------------------------------------------------------------------
   Formatting helpers
   -------------------------------------------------------------------------- */

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return char;
    }
  });
}

function parseIso(iso) {
  const [year, month, day] = String(iso).split("-").map(Number);
  return { year, month, day };
}

function numberWord(value, capitalize = false) {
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

function withCommas(integerString) {
  return integerString.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function fmtInt(value) {
  return withCommas(String(Math.round(Number(value))));
}

function fmtFixed(value, digits) {
  const fixed = Number(value).toFixed(digits);
  const [whole, fraction] = fixed.split(".");
  const grouped = withCommas(whole.replace("-", ""));
  return `${fixed.startsWith("-") ? "−" : ""}${grouped}${fraction ? `.${fraction}` : ""}`;
}

function fmtRate(pct) {
  if (pct === null || pct === undefined) return "—";
  return `${Number(pct).toFixed(2)}%`;
}

function fmtRatio(ratio) {
  if (ratio === null || ratio === undefined) return "—";
  const digits = Math.abs(ratio) < 2 ? 2 : 1;
  return `${Number(ratio).toFixed(digits)}×`;
}

function fmtMs(value) {
  if (value === null || value === undefined) return "—";
  const number = Number(value);
  const rendered = Number.isInteger(number) ? fmtInt(number) : fmtFixed(number, 1);
  return `${rendered} ms`;
}

function fmtMsNumber(value) {
  if (value === null || value === undefined) return "—";
  const number = Number(value);
  return Number.isInteger(number) ? fmtInt(number) : fmtFixed(number, 1);
}

function fmtUsd(value) {
  const number = Number(value) || 0;
  const sign = number < 0 ? "−" : "";
  return `${sign}$${fmtFixed(Math.abs(number), 2)}`;
}

function signedPct(value) {
  if (value === null || value === undefined) return "—";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${Math.abs(Number(value)).toFixed(1)}%`;
}

function signedPp(value) {
  if (value === null || value === undefined) return "—";
  const rounded = Number(Number(value).toFixed(2));
  if (rounded === 0) return "0.00 pp";
  const sign = rounded > 0 ? "+" : "−";
  return `${sign}${Math.abs(rounded).toFixed(2)} pp`;
}

function signedMs(value) {
  if (value === null || value === undefined) return "—";
  const number = Number(value);
  const rounded = Number.isInteger(number) ? number : Number(number.toFixed(1));
  if (rounded === 0) return "0 ms";
  const sign = rounded > 0 ? "+" : "−";
  const absolute = Math.abs(rounded);
  return `${sign}${Number.isInteger(absolute) ? fmtInt(absolute) : fmtFixed(absolute, 1)} ms`;
}

function fmtCompact(value) {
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

function fmtLongDate(iso) {
  const { year, month, day } = parseIso(iso);
  return `${day} ${MONTHS_LONG[month - 1]} ${year}`;
}

function fmtDateLong(iso) {
  const { year, month, day } = parseIso(iso);
  return `${day} ${MONTHS_SHORT[month - 1]} ${year}`;
}

function fmtDayMonth(iso) {
  const { month, day } = parseIso(iso);
  return `${day} ${MONTHS_SHORT[month - 1]}`;
}

function fmtLongRange(from, to) {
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

function fmtShortRange(from, to) {
  const a = parseIso(from);
  const b = parseIso(to);
  if (a.year === b.year && a.month === b.month) {
    if (a.day === b.day) return `${a.day} ${MONTHS_SHORT[a.month - 1]}`;
    return `${a.day}–${b.day} ${MONTHS_SHORT[a.month - 1]}`;
  }
  if (a.year === b.year) {
    return `${a.day} ${MONTHS_SHORT[a.month - 1]} – ${b.day} ${MONTHS_SHORT[b.month - 1]}`;
  }
  return `${a.day} ${MONTHS_SHORT[a.month - 1]} ${a.year} – ${b.day} ${MONTHS_SHORT[b.month - 1]} ${b.year}`;
}

function serviceLabel(service) {
  const acronyms = new Set(["api", "id", "ui", "sdk"]);
  return String(service)
    .split("-")
    .map((part) => (acronyms.has(part) ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1)))
    .join(" ");
}

function plural(count, singular, pluralForm = `${singular}s`) {
  return count === 1 ? singular : pluralForm;
}

function windowPosition(date, window) {
  if (!window) return "outside";
  if (date >= window.recentFrom && date <= window.recentTo) return "recent";
  if (date >= window.priorFrom && date <= window.priorTo) return "prior";
  return "outside";
}

/* --------------------------------------------------------------------------
   Loading & filter state
   -------------------------------------------------------------------------- */

function setLoading(isLoading) {
  els.dashboard.classList.toggle("is-loading", isLoading);
  els.dashboard.setAttribute("aria-busy", isLoading ? "true" : "false");
}

function showError(message) {
  els.filterError.textContent = message;
  els.filterError.hidden = false;
}

function hideError() {
  els.filterError.hidden = true;
  els.filterError.textContent = "";
}

function announce(message) {
  els.liveRegion.textContent = "";
  window.setTimeout(() => {
    els.liveRegion.textContent = message;
  }, 40);
}

function buildParamsFromControls() {
  const params = new URLSearchParams();
  if (els.from.value) params.set("from", els.from.value);
  if (els.to.value) params.set("to", els.to.value);
  if (els.service.value && els.service.value !== "all") params.set("service", els.service.value);
  const q = els.q.value.trim();
  if (q) params.set("q", q);
  return params;
}

function populateServiceOptions(payload) {
  const dataset = payload.meta.dataset;
  els.from.min = dataset.from;
  els.from.max = dataset.to;
  els.to.min = dataset.from;
  els.to.max = dataset.to;

  if (!state.optionsRendered || els.service.options.length <= 1) {
    const options = [
      `<option value="all">All ${dataset.services.length} services</option>`,
      ...dataset.services.map(
        (service) => `<option value="${esc(service)}">${esc(service)}</option>`,
      ),
    ];
    els.service.innerHTML = options.join("");
    state.optionsRendered = true;
  }
}

function applyFiltersToControls(filters) {
  els.from.value = filters.from;
  els.to.value = filters.to;
  els.service.value = filters.service;
  els.q.value = filters.q;
}

function syncUrl(payload) {
  const filters = payload.meta.filters;
  const dataset = payload.meta.dataset;
  const params = new URLSearchParams();
  if (filters.from !== dataset.from) params.set("from", filters.from);
  if (filters.to !== dataset.to) params.set("to", filters.to);
  if (filters.service !== "all") params.set("service", filters.service);
  if (filters.q) params.set("q", filters.q);
  const query = params.toString();
  const nextUrl = `${window.location.pathname}${query ? `?${query}` : ""}`;
  window.history.replaceState(null, "", nextUrl);
}

async function fetchDashboard(params, { syncControls = false } = {}) {
  const seq = ++state.requestSeq;
  setLoading(true);
  hideError();

  try {
    const query = params.toString();
    const response = await fetch(`/api/dashboard${query ? `?${query}` : ""}`, {
      headers: { Accept: "application/json" },
    });
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (seq !== state.requestSeq) return { ok: false, stale: true };

    if (!response.ok) {
      setLoading(false);
      return {
        ok: false,
        status: response.status,
        error: data && data.error ? data.error : `The dashboard request failed (${response.status}).`,
      };
    }

    state.payload = data;
    populateServiceOptions(data);
    if (syncControls) applyFiltersToControls(data.meta.filters);
    renderDashboard(data);
    syncUrl(data);
    setLoading(false);

    const signal = data.signal;
    const signalSummary =
      signal.status === "deteriorating" && signal.service
        ? `Morning signal: ${serviceLabel(signal.service.service)} needs attention.`
        : signal.status === "steady"
          ? "Morning signal: no material deterioration."
          : "Morning signal unavailable for this view.";
    announce(
      `View updated for ${fmtLongRange(data.meta.filters.from, data.meta.filters.to)}, ${data.summary.servicesInView} ${plural(data.summary.servicesInView, "service")}. ${signalSummary}`,
    );
    return { ok: true, status: 200 };
  } catch {
    if (seq !== state.requestSeq) return { ok: false, stale: true };
    setLoading(false);
    return {
      ok: false,
      status: 0,
      error: "Could not reach the dashboard API. Check that the local server is still running, then try again.",
    };
  }
}

async function loadFromControls({ focusAfter = null } = {}) {
  window.clearTimeout(state.debounceTimer);
  const result = await fetchDashboard(buildParamsFromControls());
  if (result.stale) return;
  if (!result.ok) {
    if (result.error) showError(result.error);
    if (focusAfter) focusAfter.focus();
    return;
  }
  if (focusAfter) focusAfter.focus();
}

function resetFilters({ focus = false } = {}) {
  window.clearTimeout(state.debounceTimer);
  const dataset = state.payload ? state.payload.meta.dataset : null;
  els.from.value = dataset ? dataset.from : "";
  els.to.value = dataset ? dataset.to : "";
  els.service.value = "all";
  els.q.value = "";
  void loadFromControls({ focusAfter: focus ? els.service : null });
}

/* --------------------------------------------------------------------------
   Dashboard rendering
   -------------------------------------------------------------------------- */

function renderDashboard(payload) {
  renderHero(payload);
  renderSummary(payload);
  renderSignal(payload);
  state.chartMode = getChartGeometry().mode;
  renderStatus(payload.signal);
  renderServices(payload);
  if (!state.qualityRendered) {
    renderQuality(payload.dataQuality);
    state.qualityRendered = true;
  }
}

function renderHero(payload) {
  const dataset = payload.meta.dataset;
  const end = parseIso(dataset.to);

  els.topbarEdition.textContent = `${MONTHS_LONG[end.month - 1]} ${end.year}`;
  els.heroPeriod.textContent = fmtLongRange(dataset.from, dataset.to);
  els.heroRecords.innerHTML = `${fmtInt(dataset.cleanRows)} <small>/ ${fmtInt(dataset.rawRows)} raw rows</small>`;
  els.heroDek.textContent = `${numberWord(dataset.days, true)} days of usage across ${numberWord(dataset.services.length)} services — reconciled, compared and reduced to what needs attention before the stand-up.`;

  const window = payload.signal.window;
  if (window) {
    els.heroWindow.textContent = `${fmtShortRange(window.recentFrom, window.recentTo)} vs ${fmtShortRange(window.priorFrom, window.priorTo)}`;
  } else {
    els.heroWindow.textContent = "Needs 8+ calendar days";
  }
}

function renderSummary(payload) {
  const summary = payload.summary;
  const totalServices = payload.meta.dataset.services.length;

  if (summary.servicesInView === 0) {
    els.metricErrorRate.textContent = "—";
    els.metricErrorNote.textContent = "No services in view";
    els.metricRequests.textContent = "—";
    els.metricRequestsNote.textContent = "No services in view";
    els.metricCost.textContent = "—";
    els.metricCostNote.textContent = "No services in view";
    return;
  }

  els.metricErrorRate.innerHTML =
    summary.weightedErrorRatePct === null
      ? "—"
      : `${Number(summary.weightedErrorRatePct).toFixed(2)}<span class="unit">%</span>`;
  els.metricErrorNote.textContent = `${fmtInt(summary.errors)} errors ÷ ${fmtInt(summary.requests)} requests`;

  const compact = fmtCompact(summary.requests);
  els.metricRequests.innerHTML = `${esc(compact.value)}${
    compact.unit ? `<span class="unit">${esc(compact.unit)}</span>` : ""
  }`;
  els.metricRequestsNote.textContent = `${fmtInt(summary.requests)} requests · ${summary.servicesInView} of ${totalServices} services · ${summary.recordsIncluded} clean ${plural(summary.recordsIncluded, "record")}`;

  const cost = Number(summary.observedCostUsd) || 0;
  const whole = Math.floor(cost + 1e-9);
  const cents = Math.round((cost - whole) * 100);
  els.metricCost.innerHTML = `$${fmtInt(whole)}<span class="unit">.${String(cents).padStart(2, "0")}</span>`;
  els.metricCostNote.textContent =
    summary.costExcludedRows > 0
      ? `${summary.costExcludedRows} negative ${plural(summary.costExcludedRows, "reading")} excluded field-wise · ${summary.costObservedRows} of ${summary.recordsIncluded} rows counted`
      : `${summary.costObservedRows} valid cost ${plural(summary.costObservedRows, "reading")} · non-negative cost only`;
}

function renderStatus(signal) {
  const map = {
    deteriorating: { className: "status-pill status-pill--alert", label: "Needs attention" },
    steady: { className: "status-pill status-pill--steady", label: "Within thresholds" },
    insufficient_data: { className: "status-pill", label: "Not enough data" },
    no_services: { className: "status-pill", label: "No matches" },
  };
  const item = map[signal.status] || map.insufficient_data;
  els.signalStatus.innerHTML = `<span class="${item.className}">${item.label}</span>`;
}

function windowLineHtml(window) {
  return `Recent <strong>${esc(fmtShortRange(window.recentFrom, window.recentTo))}</strong> vs prior <strong>${esc(fmtShortRange(window.priorFrom, window.priorTo))}</strong> <span aria-hidden="true">·</span> ${window.days} days each`;
}

function whyListHtml(items, quiet = false) {
  return `<ol class="why-list">${items
    .map(
      (item, index) => `
        <li class="why-item">
          <span class="why-index" aria-hidden="true">${String(index + 1).padStart(2, "0")}</span>
          <div class="why-body">
            <h4>${esc(item.label)}</h4>
            <p>${item.html}</p>
          </div>
        </li>`,
    )
    .join("")}</ol>`;
}

function alertWhyItems(comparison) {
  const prior = comparison.prior;
  const recent = comparison.recent;
  const breadth = comparison.breadth;

  let errorHtml;
  if (prior.errors === 0 && recent.errors > 0) {
    errorHtml = `<strong>${fmtInt(recent.errors)}</strong> errors in the recent window vs none prior. That is about <strong>${fmtInt(comparison.excessErrorsAtPriorRate)}</strong> more than the prior rate would predict.`;
  } else if (comparison.errorSignal) {
    const errorRatio =
      comparison.errorsRatio !== null ? ` (${fmtRatio(comparison.errorsRatio)})` : "";
    errorHtml = `<strong>${fmtInt(recent.errors)}</strong> errors vs <strong>${fmtInt(prior.errors)}</strong> in the prior window${errorRatio}. That is about <strong>${fmtInt(comparison.excessErrorsAtPriorRate)}</strong> more errors than the prior rate would predict.`;
  } else {
    errorHtml = `Errors were <strong>${fmtRate(recent.weightedErrorRatePct)}</strong> of requests vs <strong>${fmtRate(prior.weightedErrorRatePct)}</strong> prior — below the error-rate threshold.`;
  }

  let latencyHtml;
  if (prior.medianDailyP95Ms === null || recent.medianDailyP95Ms === null) {
    latencyHtml = "There were not enough daily p95 readings to compare latency across both windows.";
  } else {
    const p95Ratio = comparison.p95Ratio !== null ? ` (${fmtRatio(comparison.p95Ratio)})` : "";
    let breadthText = "";
    const allError = breadth.allRecentErrorRatesAbovePriorMax === true;
    const allLatency = breadth.allRecentP95AbovePriorMax === true;
    if (allError && allLatency) {
      breadthText =
        " Every observed day in the recent window was worse than every day in the prior window on both error rate and daily p95 — a broad shift, not a one-day spike.";
    } else if (allLatency) {
      breadthText = ` All ${breadth.recentP95Days} recent p95 readings exceeded the prior window’s highest daily reading.`;
    } else if (allError) {
      breadthText = ` All ${breadth.recentErrorRateDays} recent observations exceeded the prior window’s highest daily error rate.`;
    } else if (breadth.recentP95Days > 0 && breadth.abovePriorMedianP95Days > 0) {
      breadthText = ` ${breadth.abovePriorMedianP95Days} of ${breadth.recentP95Days} recent p95 readings sat above the prior window’s median.`;
    }
    latencyHtml = `Median of daily p95 readings moved from <strong>${fmtMs(prior.medianDailyP95Ms)}</strong> to <strong>${fmtMs(recent.medianDailyP95Ms)}</strong>${p95Ratio}.${breadthText}`;
  }

  const change = comparison.requestsChangePct;
  let trafficHtml;
  if (change === null) {
    trafficHtml = "Request volume could not be compared between the two windows.";
  } else if (Math.abs(change) <= 5) {
    trafficHtml = `Requests were <strong>${Math.abs(change).toFixed(1)}% ${change <= 0 ? "lower" : "higher"}</strong> than in the prior window, so volume does not explain the move.`;
  } else {
    const ratio = comparison.errorSignal ? comparison.errorsRatio : comparison.p95Ratio;
    const movement = comparison.errorSignal ? "errors" : "median daily p95";
    trafficHtml = `Requests ${change > 0 ? "rose" : "fell"} <strong>${Math.abs(change).toFixed(1)}%</strong> while ${movement} moved ${ratio !== null ? `<strong>${fmtRatio(ratio)}</strong>` : "more sharply"} vs the prior window; traffic alone does not account for the gap.`;
  }

  return [
    { label: "Errors", html: errorHtml },
    { label: "Latency", html: latencyHtml },
    { label: "Traffic", html: trafficHtml },
  ];
}

function alertDeckHtml(comparison, window) {
  const priorWord = window.days === 7 ? "week’s" : `${window.days}-day window’s`;
  const parts = [];
  if (comparison.errorSignal) {
    const ratioText =
      comparison.errorRateRatio !== null
        ? ` — <strong>${fmtRatio(comparison.errorRateRatio)}</strong> the prior ${priorWord} rate`
        : "";
    parts.push(
      `Weighted error rate rose from <strong>${fmtRate(comparison.prior.weightedErrorRatePct)}</strong> to <strong>${fmtRate(comparison.recent.weightedErrorRatePct)}</strong>${ratioText}.`,
    );
  }
  if (comparison.latencySignal) {
    const ratioText =
      comparison.p95Ratio !== null ? ` (<strong>${fmtRatio(comparison.p95Ratio)}</strong>)` : "";
    parts.push(
      `Median daily p95 rose from <strong>${fmtMs(comparison.prior.medianDailyP95Ms)}</strong> to <strong>${fmtMs(comparison.recent.medianDailyP95Ms)}</strong>${ratioText}.`,
    );
  }
  return parts.join(" ");
}

function alertHeadline(label, service) {
  return service === "search" ? `${label} is deteriorating.` : `${label} needs attention.`;
}

function steadyDeckHtml(signal, comparison) {
  const window = signal.window;
  const label = serviceLabel(comparison.service);
  const multiple = signal.scope.servicesCompared > 1;
  const prior = comparison.prior;
  const recent = comparison.recent;

  if (multiple) {
    return `None of the <strong>${signal.scope.servicesCompared}</strong> compared services crossed the alert threshold in the latest ${window.days} days. <strong>${esc(label)}</strong> showed the largest relative move, still inside both limits.`;
  }

  const errorRatio =
    comparison.errorRateRatio !== null ? ` (${fmtRatio(comparison.errorRateRatio)})` : "";
  const p95Ratio = comparison.p95Ratio !== null ? ` (${fmtRatio(comparison.p95Ratio)})` : "";
  return `Weighted error rate was <strong>${fmtRate(recent.weightedErrorRatePct)}</strong> vs <strong>${fmtRate(prior.weightedErrorRatePct)}</strong> in the prior ${window.days}-day window${errorRatio}. Median daily p95 was <strong>${fmtMs(recent.medianDailyP95Ms)}</strong> vs <strong>${fmtMs(prior.medianDailyP95Ms)}</strong>${p95Ratio}.`;
}

function steadyWhyItems(signal, comparison) {
  const label = serviceLabel(comparison.service);
  const prior = comparison.prior;
  const recent = comparison.recent;
  const errorRatio =
    comparison.errorRateRatio !== null ? ` (${fmtRatio(comparison.errorRateRatio)})` : "";
  const p95Ratio = comparison.p95Ratio !== null ? ` (${fmtRatio(comparison.p95Ratio)})` : "";

  const errorHtml = `${esc(label)}: weighted error rate moved from <strong>${fmtRate(prior.weightedErrorRatePct)}</strong> to <strong>${fmtRate(recent.weightedErrorRatePct)}</strong>${errorRatio}, a change of <strong>${signedPp(comparison.errorRateDeltaPp)}</strong>. The alert needs at least +0.25 pp and 1.5×.`;

  const latencyHtml =
    prior.medianDailyP95Ms === null || recent.medianDailyP95Ms === null
      ? `${esc(label)} did not have enough daily p95 readings in both windows for a latency comparison.`
      : `${esc(label)}: median of daily p95 readings moved from <strong>${fmtMs(prior.medianDailyP95Ms)}</strong> to <strong>${fmtMs(recent.medianDailyP95Ms)}</strong>${p95Ratio}, a change of <strong>${signedMs(comparison.p95DeltaMs)}</strong>. The alert needs at least +25 ms and 1.5×.`;

  const skipped = signal.scope.skipped;
  const skippedText =
    skipped.length > 0
      ? ` Skipped for thin data: ${skipped.map((item) => `${esc(item.service)}`).join(", ")}.`
      : "";
  const scopeHtml = `<strong>${signal.scope.servicesCompared}</strong> of ${signal.scope.servicesInView} ${plural(signal.scope.servicesInView, "service")} had enough observations in both ${signal.window.days}-day windows.${skippedText}`;

  return [
    { label: "Errors", html: errorHtml },
    { label: "Latency", html: latencyHtml },
    { label: "Scope", html: scopeHtml },
  ];
}

function chartTableHtml(daily, window) {
  const rows = daily
    .map((point) => {
      const position = windowPosition(point.date, window);
      const tag =
        position === "recent"
          ? `<span class="table-window table-window--recent">Recent</span>`
          : position === "prior"
            ? `<span class="table-window table-window--prior">Prior</span>`
            : `<span class="table-window">—</span>`;
      return `<tr>
        <td>${esc(fmtDateLong(point.date))}</td>
        <td>${tag}</td>
        <td>${point.errorRatePct !== null ? fmtRate(point.errorRatePct) : "—"}</td>
        <td>${point.p95Ms !== null ? fmtMs(point.p95Ms) : "—"}</td>
        <td>${point.requests !== null ? fmtInt(point.requests) : "Missing"}</td>
      </tr>`;
    })
    .join("");

  return `<details class="chart-table">
    <summary>View daily values</summary>
    <div class="chart-table-scroll">
      <table>
        <caption class="sr-only">Daily values for the signal service</caption>
        <thead>
          <tr><th scope="col">Date</th><th scope="col">Window</th><th scope="col">Error rate</th><th scope="col">Daily p95</th><th scope="col">Requests</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  </details>`;
}

function trendPanelHtml(comparison, window, footNote, footRight) {
  const label = serviceLabel(comparison.service);
  return `<div class="signal-visual">
    <div class="trend-head">
      <div>
        <p class="trend-kicker">Daily pattern</p>
        <h3 class="trend-title">${esc(label)} <span class="trend-slash">/</span> error rate &amp; daily p95</h3>
      </div>
      <div class="trend-legend" role="group" aria-label="Chart legend">
        <span class="legend-item"><i class="legend-swatch legend-swatch--earlier" aria-hidden="true"></i>Earlier</span>
        <span class="legend-item"><i class="legend-swatch legend-swatch--prior" aria-hidden="true"></i>Prior window</span>
        <span class="legend-item"><i class="legend-swatch legend-swatch--recent" aria-hidden="true"></i>Recent window</span>
      </div>
    </div>
    <div class="chart-wrap" data-chart-wrap>
      ${buildTrendSvg(comparison, window)}
      <div class="chart-tooltip" data-chart-tooltip aria-hidden="true"></div>
    </div>
    <div class="chart-foot">
      <span>${footNote}</span>
      <span>${footRight}</span>
    </div>
    ${chartTableHtml(comparison.daily, window)}
  </div>`;
}

function renderSignal(payload) {
  const signal = payload.signal;

  if (signal.status === "deteriorating" && signal.service && signal.window) {
    const comparison = signal.service;
    const label = serviceLabel(comparison.service);
    const deck = alertDeckHtml(comparison, signal.window);
    const why = alertWhyItems(comparison);
    const nextStep = `Review recent <strong>${esc(comparison.service)}</strong> changes and upstream dependencies, then split failures by operation, dependency and error type. This file cannot identify which one is responsible.`;

    els.signalRoot.innerHTML = `<article class="signal-card signal-card--alert">
      <div class="signal-main">
        <p class="signal-kicker">${esc(label)} <span class="kicker-dot" aria-hidden="true">·</span> ${esc(comparison.region)}</p>
        <h2 class="signal-headline" id="signal-heading">${esc(alertHeadline(label, comparison.service))}</h2>
        <p class="signal-deck">${deck}</p>
        <p class="signal-window">${windowLineHtml(signal.window)}</p>
        <div class="signal-why">
          <h3 class="micro-heading">Why it stands out</h3>
          ${whyListHtml(why)}
        </div>
        <div class="next-step">
          <span class="next-step-mark" aria-hidden="true">→</span>
          <div>
            <p class="micro-heading">Start here</p>
            <p>${nextStep}</p>
          </div>
        </div>
        <p class="signal-caveat"><strong>Root cause is not established.</strong> The source file carries usage totals, daily p95 and cost — no deploy, dependency or error-type telemetry.</p>
      </div>
      ${trendPanelHtml(
        comparison,
        signal.window,
        `Bands mark <strong>prior</strong> and <strong>recent</strong> ${signal.window.days}-day windows.`,
        "Gaps mark missing p95 readings.",
      )}
    </article>`;

    attachChartInteractions(comparison.daily, signal.window);
    return;
  }

  if (signal.status === "steady" && signal.service && signal.window) {
    const comparison = signal.service;
    const label = serviceLabel(comparison.service);
    const multiple = signal.scope.servicesCompared > 1;
    const why = steadyWhyItems(signal, comparison);
    const skipped = signal.scope.skipped;
    const skippedText =
      skipped.length > 0
        ? ` ${skipped.length} ${plural(skipped.length, "service")} ${skipped.length === 1 ? "was" : "were"} skipped for thin data.`
        : "";

    els.signalRoot.innerHTML = `<article class="signal-card signal-card--quiet">
      <div class="signal-main">
        <p class="signal-kicker">${multiple ? `Scope <span class="kicker-dot" aria-hidden="true">·</span> ${signal.scope.servicesCompared} of ${signal.scope.servicesInView} services compared` : `${esc(label)} <span class="kicker-dot" aria-hidden="true">·</span> ${esc(comparison.region)}`}</p>
        <h2 class="signal-headline" id="signal-heading">No material deterioration.</h2>
        <p class="signal-deck">${steadyDeckHtml(signal, comparison)}</p>
        <p class="signal-window">${windowLineHtml(signal.window)}</p>
        <div class="signal-why">
          <h3 class="micro-heading">What we checked</h3>
          ${whyListHtml(why, true)}
        </div>
        <div class="quiet-note">
          <span class="quiet-note-mark" aria-hidden="true">✓</span>
          <div>
            <p class="micro-heading">No action flagged</p>
            <p>A quiet signal is a threshold check on aggregate telemetry, not a guarantee of service health.${skippedText}</p>
          </div>
        </div>
        <p class="signal-caveat"><strong>Definitions matter.</strong> Latency is compared using the median of each window’s daily p95 readings; no pooled percentile is inferred from daily summaries.</p>
      </div>
      ${trendPanelHtml(
        comparison,
        signal.window,
        `Bands mark <strong>prior</strong> and <strong>recent</strong> ${signal.window.days}-day windows.`,
        multiple ? `Shown: <strong>${esc(label)}</strong>, largest relative move.` : `Selected service: <strong>${esc(label)}</strong>.`,
      )}
    </article>`;

    attachChartInteractions(comparison.daily, signal.window);
    return;
  }

  renderSignalNote(payload);
}

function renderSignalNote(payload) {
  const signal = payload.signal;
  const filters = payload.meta.filters;

  let kicker = "Morning signal";
  let headline = "Not enough days to compare.";
  let deck = signal.reason || "Select a wider date range to compute the morning signal.";

  if (signal.status === "no_services") {
    kicker = "Morning signal <span class=\"kicker-dot\" aria-hidden=\"true\">·</span> no matches";
    headline = "No services in view.";
    deck = filters.q
      ? `No service or region matches “<strong>${esc(filters.q)}</strong>” under the current service filter. Adjust the search above or reset the view.`
      : "No services match the current filters. Adjust the service filter above or reset the view.";
  } else if (signal.status === "insufficient_data" && filters.from <= filters.to) {
    deck = `${esc(signal.reason || "Select a wider date range.")} Metrics and the scorecard still reflect the selected range.`;
  }

  els.signalRoot.innerHTML = `<article class="signal-card signal-card--note signal-card--simple">
    <div class="signal-main">
      <p class="signal-kicker">${kicker}</p>
      <h2 class="signal-headline" id="signal-heading">${esc(headline)}</h2>
      <p class="signal-deck">${deck}</p>
    </div>
    <aside class="signal-aside">
      <p class="micro-heading">How the signal works</p>
      <p>The check compares equal windows at the end of the selected range. A service is flagged when its weighted error rate rises by at least <strong>0.25 pp and 1.5×</strong>, or its median daily p95 rises by at least <strong>25 ms and 1.5×</strong>.</p>
      <p>At least <strong>8 calendar days</strong> are needed for two 4-day windows. Ranges of 14 days or more use two full 7-day windows.</p>
    </aside>
  </article>`;
}

/* --------------------------------------------------------------------------
   Service scorecard
   -------------------------------------------------------------------------- */

function renderServices(payload) {
  const services = payload.services;
  const total = payload.meta.dataset.services.length;
  const filtered =
    payload.meta.filters.service !== "all" ||
    services.length !== total ||
    Boolean(payload.meta.filters.q);

  els.servicesIntro.textContent = filtered
    ? `Showing ${services.length} of ${total} services in this view. Sorted by weighted error rate, highest first; each sparkline uses its own scale.`
    : "Highest weighted error rate first. Sparklines trace daily error rate across the selected range, each on its own scale.";

  if (services.length === 0) {
    els.servicesRoot.innerHTML = `<div class="table-empty">
      <p class="table-empty-title">No services match this view.</p>
      <p>Try a different service, region or date range. Reset clears the service and search filters and returns to the full month.</p>
      <button type="button" class="text-link" data-action="reset">Reset filters</button>
    </div>`;
    return;
  }

  const flaggedService =
    payload.signal.status === "deteriorating" && payload.signal.service
      ? payload.signal.service.service
      : null;

  const rows = services
    .map((service) => {
      const flagged = service.service === flaggedService;
      const missingCount = service.missingDates.length;
      const flags = [
        flagged ? `<span class="row-flag">Signal</span>` : "",
        missingCount > 0
          ? `<span class="row-flag row-flag--muted" title="Missing: ${esc(service.missingDates.join(", "))}">${missingCount} ${plural(missingCount, "day")} missing</span>`
          : "",
      ]
        .filter(Boolean)
        .join("");

      const p95Note =
        service.p95ExcludedDays > 0
          ? `<span class="cell-note" title="Null latency is excluded field-wise from this median only.">${service.p95ObservedDays} of ${service.daysObserved} readings</span>`
          : "";
      const costNote =
        service.costExcludedRows > 0
          ? `<span class="cell-note cell-note--amber" title="Negative cost is excluded field-wise from cost totals only.">${service.costExcludedRows} negative ${plural(service.costExcludedRows, "reading")} excluded</span>`
          : "";

      return `<tr class="${flagged ? "is-flagged" : ""}">
        <td class="cell-service" data-label="Service">
          <div class="service-identity">
            <button type="button" class="service-button" data-service="${esc(service.service)}" title="Filter the brief to ${esc(service.service)}">${esc(service.service)}</button>
            ${flags}
            <span class="service-region">${esc(service.region)}</span>
          </div>
        </td>
        <td class="num cell-requests" data-label="Requests">${fmtInt(service.requests)}</td>
        <td class="num cell-rate" data-label="Weighted error rate">${fmtRate(service.weightedErrorRatePct)}</td>
        <td class="cell-trend" data-label="Daily error-rate trend">
          <div class="sparkline">${buildSparkline(service, payload.signal.window, flagged)}</div>
        </td>
        <td class="num cell-p95" data-label="Median daily p95 (ms)">${fmtMsNumber(service.medianDailyP95Ms)}${p95Note}</td>
        <td class="num cell-cost" data-label="Observed cost">${fmtUsd(service.observedCostUsd)}${costNote}</td>
      </tr>`;
    })
    .join("");

  els.servicesRoot.innerHTML = `<table class="services-table">
    <caption class="sr-only">Service summary for the selected date range, sorted by weighted error rate</caption>
    <colgroup>
      <col class="col-service" /><col class="col-requests" /><col class="col-rate" /><col class="col-spark" /><col class="col-p95" /><col class="col-cost" />
    </colgroup>
    <thead>
      <tr>
        <th scope="col">Service</th>
        <th scope="col" class="num">Requests</th>
        <th scope="col" class="num">Weighted error rate</th>
        <th scope="col">Daily error-rate trend</th>
        <th scope="col" class="num">Median daily p95 <span class="th-unit">ms</span></th>
        <th scope="col" class="num">Observed cost</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function buildSparkline(service, window, flagged) {
  const values = service.daily.map((point) => point.errorRatePct);
  const valid = values.filter((value) => value !== null && Number.isFinite(value));
  if (valid.length === 0) return `<span class="sparkline-empty">No readings</span>`;

  const width = 156;
  const height = 40;
  const xStart = 2;
  const xEnd = 154;
  const top = 5;
  const bottom = 35;
  const n = values.length;
  const step = (xEnd - xStart) / n;
  const xAt = (index) => xStart + step * (index + 0.5);
  const max = Math.max(...valid);
  const scaleMax = max > 0 ? max * 1.12 : 1;
  const yFor = (value) => bottom - (value / scaleMax) * (bottom - top);

  const linePath = buildLinePath(values, (index, value) => ({ x: xAt(index), y: yFor(value) }));
  const recentIndices = service.daily
    .map((point, index) => (windowPosition(point.date, window) === "recent" ? index : -1))
    .filter((index) => index >= 0);

  let clipDef = "";
  let recentPath = "";
  const clipId = `spark-clip-${service.service}`;
  if (flagged && window && recentIndices.length > 0 && linePath) {
    const first = recentIndices[0];
    const last = recentIndices[recentIndices.length - 1];
    const clipX = xStart + step * first;
    const clipWidth = step * (last - first + 1);
    clipDef = `<defs><clipPath id="${esc(clipId)}"><rect x="${clipX.toFixed(2)}" y="0" width="${clipWidth.toFixed(2)}" height="${height}" /></clipPath></defs>`;
    recentPath = `<path class="spark-recent" d="${linePath}" clip-path="url(#${esc(clipId)})" />`;
  }

  let lastIndex = -1;
  for (let i = values.length - 1; i >= 0; i -= 1) {
    if (values[i] !== null && Number.isFinite(values[i])) {
      lastIndex = i;
      break;
    }
  }
  if (lastIndex < 0) return `<span class="sparkline-empty">No readings</span>`;

  const lastValue = values[lastIndex];
  const lastIsRecent = flagged && windowPosition(service.daily[lastIndex].date, window) === "recent";
  const firstValue = valid[0];
  const low = Math.min(...valid);
  const high = Math.max(...valid);
  const missingNote = service.missingDates.length
    ? ` ${service.missingDates.length} missing ${plural(service.missingDates.length, "day")}.`
    : "";
  const label = `Daily error rate for ${service.service}: ${valid.length} ${plural(valid.length, "reading")} from ${fmtRate(firstValue)} to ${fmtRate(lastValue)}; low ${fmtRate(low)}, high ${fmtRate(high)}.${missingNote}`;

  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">
    ${clipDef}
    ${linePath ? `<path class="spark-base" d="${linePath}" />` : ""}
    ${recentPath}
    <circle class="spark-dot${lastIsRecent ? " spark-dot--recent" : ""}" cx="${xAt(lastIndex).toFixed(2)}" cy="${yFor(lastValue).toFixed(2)}" r="2.7" />
  </svg>`;
}

/* --------------------------------------------------------------------------
   Trend chart
   -------------------------------------------------------------------------- */

function buildLinePath(values, pointFor) {
  const parts = [];
  let current = [];
  values.forEach((value, index) => {
    if (typeof value === "number" && Number.isFinite(value)) {
      current.push(pointFor(index, value));
    } else {
      if (current.length >= 2) parts.push(current);
      current = [];
    }
  });
  if (current.length >= 2) parts.push(current);

  return parts
    .map((points) =>
      points
        .map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(2)},${point.y.toFixed(2)}`)
        .join(" "),
    )
    .join(" ");
}

function niceAxis(rawMax, targetIntervals = 3) {
  const max = rawMax > 0 && Number.isFinite(rawMax) ? rawMax : 1;
  const rough = max / targetIntervals;
  const power = 10 ** Math.floor(Math.log10(rough));
  const fraction = rough / power;
  const niceFraction =
    fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  const step = niceFraction * power;
  const upper = Math.ceil(max / step - 1e-9) * step;
  const count = Math.round(upper / step);
  const ticks = [];
  for (let i = 0; i <= count; i += 1) ticks.push(Math.round(i * step * 1e6) / 1e6);
  return { max: upper, ticks };
}

function axisTickLabel(value) {
  if (Math.abs(value) >= 1000) return fmtInt(value);
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
}

function pickXTicks(n) {
  if (n <= 8) return Array.from({ length: n }, (_, index) => index);
  const indices = new Set();
  for (let step = 0; step < 5; step += 1) {
    indices.add(Math.round((step * (n - 1)) / 4));
  }
  return [...indices].sort((a, b) => a - b);
}

function buildTrendSvg(comparison, window) {
  const daily = comparison.daily;
  const n = daily.length;
  const chart = getChartGeometry();
  const { width, height, xStart, xEnd, bandTop, bandBottom, errorTop, errorBottom, p95Top, p95Bottom, xLabelY } = chart;
  const plotWidth = xEnd - xStart;
  const step = plotWidth / n;
  const xAt = (index) => xStart + step * (index + 0.5);

  const maxError = Math.max(0, ...daily.map((point) => point.errorRatePct ?? 0));
  const maxP95 = Math.max(0, ...daily.map((point) => point.p95Ms ?? 0));
  const errorAxis = niceAxis(maxError, 3);
  const p95Axis = niceAxis(maxP95, 3);
  const errorY = (value) => errorBottom - (value / errorAxis.max) * (errorBottom - errorTop);
  const p95Y = (value) => p95Bottom - (value / p95Axis.max) * (p95Bottom - p95Top);

  const priorIndices = daily
    .map((point, index) => (windowPosition(point.date, window) === "prior" ? index : -1))
    .filter((index) => index >= 0);
  const recentIndices = daily
    .map((point, index) => (windowPosition(point.date, window) === "recent" ? index : -1))
    .filter((index) => index >= 0);

  const bandBounds = (indices) => {
    if (indices.length === 0) return null;
    const first = indices[0];
    const last = indices[indices.length - 1];
    const x = xStart + step * first;
    const bandWidth = step * (last - first + 1);
    return { x, width: bandWidth, center: x + bandWidth / 2 };
  };
  const priorBand = bandBounds(priorIndices);
  const recentBand = bandBounds(recentIndices);

  const bandHeight = bandBottom - bandTop;
  const defs = [];
  if (priorBand) {
    defs.push(
      `<clipPath id="trend-clip-prior"><rect x="${priorBand.x.toFixed(2)}" y="${bandTop}" width="${priorBand.width.toFixed(2)}" height="${bandHeight}" /></clipPath>`,
    );
  }
  if (recentBand) {
    defs.push(
      `<clipPath id="trend-clip-recent"><rect x="${recentBand.x.toFixed(2)}" y="${bandTop}" width="${recentBand.width.toFixed(2)}" height="${bandHeight}" /></clipPath>`,
    );
  }

  const bands = [];
  if (priorBand) {
    bands.push(
      `<rect x="${priorBand.x.toFixed(2)}" y="${bandTop}" width="${priorBand.width.toFixed(2)}" height="${bandHeight}" fill="rgba(14, 90, 82, 0.075)" />`,
    );
    if (priorBand.width >= 52) {
      bands.push(
        `<text class="band-label" x="${priorBand.center.toFixed(2)}" y="${bandTop - 8}" text-anchor="middle" fill="#0e5a52">PRIOR · ${priorIndices.length}D</text>`,
      );
    }
  }
  if (recentBand) {
    bands.push(
      `<rect x="${recentBand.x.toFixed(2)}" y="${bandTop}" width="${recentBand.width.toFixed(2)}" height="${bandHeight}" fill="rgba(184, 102, 29, 0.105)" />`,
    );
    if (recentBand.width >= 52) {
      bands.push(
        `<text class="band-label" x="${recentBand.center.toFixed(2)}" y="${bandTop - 8}" text-anchor="middle" fill="#8f4a12">RECENT · ${recentIndices.length}D</text>`,
      );
    }
  }

  const gridAndTicks = [];
  const addGrid = (ticks, axisMax, top, bottom, yFor, suffix) => {
    ticks.forEach((tick) => {
      const y = yFor(tick);
      gridAndTicks.push(
        `<line class="grid-line${tick === 0 ? " grid-line--zero" : ""}" x1="${xStart}" x2="${xEnd}" y1="${y.toFixed(2)}" y2="${y.toFixed(2)}" />`,
      );
      gridAndTicks.push(
        `<text class="axis-label" x="${xStart - 9}" y="${(y + 3.2).toFixed(2)}" text-anchor="end">${axisTickLabel(tick)}${suffix}</text>`,
      );
    });
  };
  addGrid(errorAxis.ticks, errorAxis.max, errorTop, errorBottom, errorY, "%");
  addGrid(p95Axis.ticks, p95Axis.max, p95Top, p95Bottom, p95Y, "");

  const errorPath = buildLinePath(
    daily.map((point) => point.errorRatePct),
    (index, value) => ({ x: xAt(index), y: errorY(value) }),
  );
  const p95Path = buildLinePath(
    daily.map((point) => point.p95Ms),
    (index, value) => ({ x: xAt(index), y: p95Y(value) }),
  );

  const lines = [];
  const addLineSet = (path, extraClass = "") => {
    if (!path) return;
    lines.push(`<path class="line-base" d="${path}" />`);
    if (priorBand) {
      lines.push(`<path class="line-prior" d="${path}" clip-path="url(#trend-clip-prior)"${extraClass} />`);
    }
    if (recentBand) {
      lines.push(`<path class="line-recent" d="${path}" clip-path="url(#trend-clip-recent)"${extraClass} />`);
    }
  };
  addLineSet(errorPath);
  addLineSet(p95Path);

  const errorDots = [];
  daily.forEach((point, index) => {
    if (point.errorRatePct === null) return;
    const position = windowPosition(point.date, window);
    const radius = position === "recent" ? 3.5 : position === "prior" ? 3.1 : 2.5;
    errorDots.push(
      `<circle class="dot-${position}" cx="${xAt(index).toFixed(2)}" cy="${errorY(point.errorRatePct).toFixed(2)}" r="${radius}" />`,
    );
  });

  const p95Dots = [];
  let p95Count = 0;
  daily.forEach((point, index) => {
    if (point.p95Ms === null) return;
    p95Count += 1;
    const position = windowPosition(point.date, window);
    const radius = position === "recent" ? 3.2 : position === "prior" ? 2.8 : 2.2;
    p95Dots.push(
      `<circle class="dot-${position}" cx="${xAt(index).toFixed(2)}" cy="${p95Y(point.p95Ms).toFixed(2)}" r="${radius}" />`,
    );
  });

  const p95Empty =
    p95Count === 0
      ? `<text class="axis-label" x="${xStart + 8}" y="${p95Top + 52}" text-anchor="start">No daily p95 readings in this view.</text>`
      : "";

  const xLabels = pickXTicks(n)
    .map((index) => {
      const anchor = index === 0 ? "start" : index === n - 1 ? "end" : "middle";
      return `<text class="x-label" x="${xAt(index).toFixed(2)}" y="${xLabelY}" text-anchor="${anchor}">${esc(fmtDayMonth(daily[index].date))}</text>`;
    })
    .join("");

  const recentLabel = fmtShortRange(window.recentFrom, window.recentTo);
  const priorLabel = fmtShortRange(window.priorFrom, window.priorTo);
  const firstError = daily.find((point) => point.errorRatePct !== null);
  const lastError = [...daily].reverse().find((point) => point.errorRatePct !== null);
  const ariaLabel = `${serviceLabel(comparison.service)} daily weighted error rate and daily p95 from ${fmtShortRange(firstError ? firstError.date : daily[0].date, lastError ? lastError.date : daily[n - 1].date)}. Recent ${window.days}-day window ${recentLabel}: error rate ${fmtRate(comparison.recent.weightedErrorRatePct)}, median daily p95 ${fmtMs(comparison.recent.medianDailyP95Ms)}. Prior ${window.days}-day window ${priorLabel}: error rate ${fmtRate(comparison.prior.weightedErrorRatePct)}, median daily p95 ${fmtMs(comparison.prior.medianDailyP95Ms)}.`;

  return `<svg class="trend-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(ariaLabel)}">
    <defs>${defs.join("")}</defs>
    ${bands.join("")}
    <text class="plot-label" x="${xStart}" y="${errorTop - 8}">WEIGHTED ERROR RATE · %</text>
    <text class="plot-label" x="${xStart}" y="${p95Top - 10}">DAILY P95 · MS</text>
    ${gridAndTicks.join("")}
    ${lines.join("")}
    ${errorDots.join("")}
    ${p95Dots.join("")}
    ${p95Empty}
    ${xLabels}
    <line class="chart-guide" data-chart-guide x1="0" y1="${bandTop}" x2="0" y2="${bandBottom}" />
  </svg>`;
}

function attachChartInteractions(daily, window) {
  const wrap = els.signalRoot.querySelector("[data-chart-wrap]");
  if (!wrap) return;
  const tooltip = wrap.querySelector("[data-chart-tooltip]");
  const guide = wrap.querySelector("[data-chart-guide]");
  const svg = wrap.querySelector("svg");
  if (!tooltip || !guide || !svg) return;

  const n = daily.length;
  const chart = getChartGeometry();
  const { width, xStart, xEnd, bandTop, bandBottom } = chart;
  const step = (xEnd - xStart) / n;
  const xAt = (index) => xStart + step * (index + 0.5);

  let touchPinned = false;

  const hide = () => {
    tooltip.classList.remove("is-visible");
    guide.style.opacity = "0";
  };

  const show = (event) => {
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || typeof event.clientX !== "number") return;
    const viewX = ((event.clientX - rect.left) / rect.width) * width;
    const index = Math.max(0, Math.min(n - 1, Math.floor((viewX - xStart) / step)));
    const point = daily[index];
    const position = windowPosition(point.date, window);

    const tag =
      position === "recent"
        ? `<span class="tooltip-tag">Recent window</span>`
        : position === "prior"
          ? `<span class="tooltip-tag tooltip-tag--prior">Prior window</span>`
          : `<span class="tooltip-tag tooltip-tag--outside">Outside windows</span>`;

    tooltip.innerHTML = `
      <div class="tooltip-date"><span>${esc(fmtDateLong(point.date))}</span>${tag}</div>
      <div class="tooltip-row"><span>Error rate</span><strong>${point.errorRatePct !== null ? fmtRate(point.errorRatePct) : "—"}</strong></div>
      <div class="tooltip-row"><span>Daily p95</span><strong>${point.p95Ms !== null ? fmtMs(point.p95Ms) : "No reading"}</strong></div>
      <div class="tooltip-row"><span>Requests</span><strong>${point.requests !== null ? fmtInt(point.requests) : "Missing"}</strong></div>
    `;

    const x = xAt(index);
    guide.setAttribute("x1", x.toFixed(2));
    guide.setAttribute("x2", x.toFixed(2));
    guide.setAttribute("y1", String(bandTop));
    guide.setAttribute("y2", String(bandBottom));
    guide.style.opacity = "1";

    tooltip.classList.add("is-visible");
    const pixelX = (x / width) * rect.width;
    const tooltipWidth = tooltip.offsetWidth || 180;
    const gap = 14;
    let left = pixelX + gap;
    if (pixelX > rect.width * 0.6) left = pixelX - tooltipWidth - gap;
    left = Math.max(4, Math.min(rect.width - tooltipWidth - 4, left));
    tooltip.style.left = `${left}px`;
    tooltip.style.top = "8px";

    if (event.pointerType === "touch") touchPinned = true;
  };

  wrap.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch" && !touchPinned) return;
    show(event);
  });
  wrap.addEventListener("pointerdown", (event) => {
    touchPinned = false;
    show(event);
  });
  wrap.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "touch") return;
    hide();
  });
  wrap.addEventListener("pointercancel", () => {
    touchPinned = false;
    hide();
  });
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (!touchPinned) return;
      if (wrap.contains(event.target)) return;
      touchPinned = false;
      hide();
    },
    { passive: true },
  );
}

/* --------------------------------------------------------------------------
   Data quality ledger
   -------------------------------------------------------------------------- */

const QUARANTINE_REASON_LABELS = {
  case_conflict: "Case conflict",
  non_canonical_service: "Non-canonical name",
  key_conflict: "Conflicting rows",
  invalid_schema: "Invalid schema",
};

function rawFactsHtml(row) {
  if (!row) return "";
  const facts = [];
  if (row.requests !== undefined) facts.push(`<span>requests <strong>${fmtInt(row.requests)}</strong></span>`);
  if (row.errors !== undefined) facts.push(`<span>errors <strong>${fmtInt(row.errors)}</strong></span>`);
  if (row.p95_ms !== undefined) {
    facts.push(`<span>p95 <strong>${row.p95_ms === null ? "null" : fmtMs(row.p95_ms)}</strong></span>`);
  }
  if (row.cost_usd !== undefined) {
    facts.push(`<span>cost <strong>${typeof row.cost_usd === "number" ? fmtUsd(row.cost_usd) : esc(String(row.cost_usd))}</strong></span>`);
  }
  return facts.join("");
}

function renderQuality(quality) {
  const counts = quality.counts;

  const chips = [
    `<span class="quality-chip"><strong>${counts.exactDuplicatesRemoved}</strong> exact ${plural(counts.exactDuplicatesRemoved, "duplicate")}</span>`,
    `<span class="quality-chip"><strong>${counts.quarantinedRows}</strong> quarantined</span>`,
    `<span class="quality-chip"><strong>${counts.missingServiceDays}</strong> ${plural(counts.missingServiceDays, "service-day")} missing</span>`,
    `<span class="quality-chip"><strong>${counts.p95NullExcludedFieldWise}</strong> latency ${plural(counts.p95NullExcludedFieldWise, "null")}</span>`,
    `<span class="quality-chip"><strong>${counts.negativeCostExcludedFieldWise}</strong> negative cost</span>`,
  ].join("");

  const quarantinedHtml =
    quality.quarantined.length === 0
      ? `<p class="dq-none">No rows were quarantined in this file.</p>`
      : quality.quarantined
          .map((item) => {
            const row = item.row;
            const reason = QUARANTINE_REASON_LABELS[item.reason] || item.reason;
            const title = row
              ? `<strong>${esc(fmtDateLong(row.date))}</strong><code>${esc(row.service)}</code><span class="dq-entry-meta">${esc(reason)} · ${esc(row.region)}</span>`
              : `<strong>Source record #${item.rawIndex}</strong><span class="dq-entry-meta">${esc(reason)}</span>`;
            return `<div class="dq-entry">
              <div class="dq-entry-title">${title}</div>
              <p>${esc(item.detail)}</p>
              ${rawFactsHtml(row) ? `<div class="dq-raw">${rawFactsHtml(row)}</div>` : ""}
              <p class="dq-raw-index">Source record #${item.rawIndex} · excluded from every metric</p>
            </div>`;
          })
          .join("");

  const missingHtml =
    quality.missing.length === 0
      ? `<p class="dq-none">Every expected service-day has a clean record.</p>`
      : quality.missing
          .map(
            (item) => `<div class="dq-entry">
              <div class="dq-entry-title"><strong>${esc(fmtDateLong(item.date))}</strong><code>${esc(item.service)}</code>${item.region ? `<span class="dq-entry-meta">${esc(item.region)}</span>` : ""}</div>
              <p>No clean record exists for this service-day after reconciliation. Left missing — no interpolation, backfill or reattribution.</p>
            </div>`,
          )
          .join("");

  const duplicatesHtml =
    quality.duplicates.length === 0
      ? `<p class="dq-none">No exact duplicate rows were found.</p>`
      : quality.duplicates
          .map(
            (item) => `<div class="dq-entry">
              <div class="dq-entry-title"><strong>${esc(fmtDateLong(item.row.date))}</strong><code>${esc(item.row.service)}</code><span class="dq-entry-meta">${esc(item.row.region)}</span></div>
              <p>Identical in every field to source record #${item.duplicateOfRawIndex}. The second copy (source record #${item.rawIndex}) was dropped once, so it adds nothing to traffic, errors, latency or cost.</p>
              <div class="dq-raw">${rawFactsHtml(item.row)}</div>
              <p class="dq-raw-index">Source record #${item.rawIndex} · dropped</p>
            </div>`,
          )
          .join("");

  const p95Html = quality.fieldExclusions.p95
    .map(
      (item) => `<div class="dq-entry">
        <div class="dq-entry-title"><strong>${esc(fmtDateLong(item.date))}</strong><code>${esc(item.service)}</code><span class="dq-entry-meta">p95_ms = null</span></div>
        <p>Excluded from latency summaries only. The row stays in traffic, error and observed-cost totals.</p>
        <p class="dq-raw-index">Source record #${item.rawIndex} · field-level exclusion</p>
      </div>`,
    )
    .join("");

  const costHtml = quality.fieldExclusions.cost
    .map(
      (item) => `<div class="dq-entry">
        <div class="dq-entry-title"><strong>${esc(fmtDateLong(item.date))}</strong><code>${esc(item.service)}</code><span class="dq-entry-meta">cost_usd = ${esc(fmtUsd(item.value))}</span></div>
        <p>Excluded from cost totals only. The row stays in traffic, error and latency totals.</p>
        <p class="dq-raw-index">Source record #${item.rawIndex} · field-level exclusion</p>
      </div>`,
    )
    .join("");

  const exclusionCount = quality.fieldExclusions.p95.length + quality.fieldExclusions.cost.length;
  const exclusionHtml =
    exclusionCount === 0
      ? `<p class="dq-none">No field-wise exclusions were needed.</p>`
      : `${p95Html}${costHtml}`;

  const passedCount = quality.checks.filter((check) => check.passed).length;
  const checksHtml = quality.checks
    .map(
      (check) => `<div class="check-item">
        <span class="check-mark${check.passed ? "" : " check-mark--failed"}" aria-hidden="true">${check.passed ? "✓" : "!"}</span>
        <div>
          <span class="check-name">${esc(check.name)} <span class="sr-only">— ${check.passed ? "passed" : "failed"}</span></span>
          <span class="check-detail">${esc(check.detail)}</span>
        </div>
      </div>`,
    )
    .join("");

  els.qualityRoot.innerHTML = `<details class="quality-panel" id="quality-details">
    <summary class="quality-summary">
      <span class="quality-summary-lead">
        <span class="quality-toggle" aria-hidden="true"></span>
        <span>
          <span class="quality-summary-title">Data quality &amp; exclusions</span>
          <span class="quality-summary-sub">${fmtInt(counts.rawRows)} raw rows reconciled to ${fmtInt(counts.cleanRows)} clean · ${counts.anomaliesLogged} ${plural(counts.anomaliesLogged, "anomaly", "anomalies")} logged</span>
        </span>
      </span>
      <span class="quality-chips">${chips}</span>
    </summary>
    <div class="quality-body">
      <div class="ledger" role="group" aria-label="Row reconciliation">
        <div class="ledger-step">
          <span class="ledger-label">Raw rows</span>
          <span class="ledger-value">${fmtInt(counts.rawRows)}</span>
        </div>
        <div class="ledger-step ledger-step--minus">
          <span class="ledger-label">Exact duplicates</span>
          <span class="ledger-value">−${fmtInt(counts.exactDuplicatesRemoved)}</span>
        </div>
        <div class="ledger-step ledger-step--minus">
          <span class="ledger-label">Quarantined</span>
          <span class="ledger-value">−${fmtInt(counts.quarantinedRows)}</span>
        </div>
        <div class="ledger-step ledger-step--result">
          <span class="ledger-label">Clean rows</span>
          <span class="ledger-value">${fmtInt(counts.cleanRows)}</span>
        </div>
      </div>
      <p class="ledger-note"><strong>Grid reconciliation:</strong> ${counts.dates} dates × ${counts.services} services = ${fmtInt(counts.expectedServiceDays)} expected service-days; ${fmtInt(counts.cleanRows)} clean + ${fmtInt(counts.missingServiceDays)} missing = ${fmtInt(counts.expectedServiceDays)}. Field-wise exclusions leave rows in place: ${fmtInt(counts.p95ObservedRows)} of ${fmtInt(counts.cleanRows)} rows carry p95; ${fmtInt(counts.costObservedRows)} of ${fmtInt(counts.cleanRows)} carry valid cost.</p>

      <div class="dq-grid">
        <article class="dq-card">
          <div class="dq-card-head">
            <h3 class="dq-card-title">Quarantine register</h3>
            <span class="dq-card-count">${quality.quarantined.length} held out</span>
          </div>
          ${quarantinedHtml}
        </article>

        <article class="dq-card">
          <div class="dq-card-head">
            <h3 class="dq-card-title">Missing service-days</h3>
            <span class="dq-card-count">${quality.missing.length} ${plural(quality.missing.length, "gap")}</span>
          </div>
          ${missingHtml}
        </article>

        <article class="dq-card">
          <div class="dq-card-head">
            <h3 class="dq-card-title">Exact duplicate removed</h3>
            <span class="dq-card-count dq-card-count--teal">${quality.duplicates.length} dropped</span>
          </div>
          ${duplicatesHtml}
        </article>

        <article class="dq-card">
          <div class="dq-card-head">
            <h3 class="dq-card-title">Field-wise exclusions</h3>
            <span class="dq-card-count dq-card-count--muted">${exclusionCount} ${plural(exclusionCount, "reading")}</span>
          </div>
          ${exclusionHtml}
        </article>
      </div>

      <div class="checks-strip">
        <div class="checks-head">
          <h3 class="checks-title">Validation checks</h3>
          <p class="checks-status"><strong class="${passedCount === quality.checks.length ? "" : "is-failed"}">${passedCount} of ${quality.checks.length} passed</strong> on the raw file</p>
        </div>
        <div class="checks-grid">${checksHtml}</div>
      </div>
    </div>
  </details>`;
}

/* --------------------------------------------------------------------------
   Boot & events
   -------------------------------------------------------------------------- */

function renderLoadFailure() {
  els.signalRoot.innerHTML = `<div class="signal-card signal-card--note signal-card--simple">
    <div class="signal-main">
      <p class="signal-kicker">Morning signal</p>
      <h2 class="signal-headline" id="signal-heading">The brief could not load.</h2>
      <p class="signal-deck">The dashboard API did not respond. Check the local server, then refresh this page.</p>
    </div>
    <aside class="signal-aside">
      <p class="micro-heading">One command</p>
      <p>From the project folder, run <strong>npm start</strong> and open the printed local address.</p>
    </aside>
  </div>`;
  els.servicesRoot.innerHTML = `<p class="loading-line">Service data is unavailable.</p>`;
  els.qualityRoot.innerHTML = `<p class="loading-line">Data-quality notes are unavailable.</p>`;
}

function bindEvents() {
  els.form.addEventListener("submit", (event) => {
    event.preventDefault();
    void loadFromControls();
  });

  els.from.addEventListener("change", () => void loadFromControls());
  els.to.addEventListener("change", () => void loadFromControls());
  els.service.addEventListener("change", () => void loadFromControls());

  els.q.addEventListener("input", () => {
    window.clearTimeout(state.debounceTimer);
    state.debounceTimer = window.setTimeout(() => void loadFromControls(), 260);
  });

  els.q.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void loadFromControls();
    }
  });

  els.reset.addEventListener("click", () => resetFilters());

  els.servicesRoot.addEventListener("click", (event) => {
    const target = event.target.closest("[data-service], [data-action='reset']");
    if (!target) return;

    if (target.getAttribute("data-action") === "reset") {
      resetFilters({ focus: true });
      return;
    }

    const service = target.getAttribute("data-service");
    if (!service) return;
    els.service.value = service;
    void loadFromControls({ focusAfter: els.service });
  });
}

async function init() {
  bindEvents();

  const initialParams = new URLSearchParams(window.location.search);
  const allowed = new URLSearchParams();
  ["from", "to", "service", "q"].forEach((key) => {
    const value = initialParams.get(key);
    if (value !== null) allowed.set(key, value);
  });

  let result = await fetchDashboard(allowed, { syncControls: true });

  // A hand-edited or stale URL should not leave the page stuck on defaults.
  if (!result.ok && !result.stale && result.status === 400 && allowed.toString()) {
    els.from.value = "";
    els.to.value = "";
    els.q.value = "";
    els.service.value = "all";
    window.history.replaceState(null, "", window.location.pathname);
    result = await fetchDashboard(new URLSearchParams(), { syncControls: true });
  }

  if (!result.ok && !result.stale) {
    setLoading(false);
    showError(result.error || "The dashboard could not load.");
    if (!state.payload) renderLoadFailure();
  }
}

let resizeTimer = null;
window.addEventListener("resize", () => {
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    const mode = getChartGeometry().mode;
    const payload = state.payload;
    if (!payload || !state.chartMode || mode === state.chartMode) return;

    const signal = payload.signal;
    if ((signal.status === "deteriorating" || signal.status === "steady") && signal.service && signal.window) {
      renderSignal(payload);
      state.chartMode = mode;
    }
  }, 140);
});

void init();
