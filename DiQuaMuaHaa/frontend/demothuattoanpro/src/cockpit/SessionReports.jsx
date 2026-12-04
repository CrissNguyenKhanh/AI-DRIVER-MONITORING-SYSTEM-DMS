import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, ChevronRight, Download, Printer, RefreshCw, Search, X } from "lucide-react";
import { dmsAuthHeaders } from "../utils/authApi.js";
import { requestIdentityJson } from "../utils/identityEnrollmentApi.js";
import {
  filterSessions, formatSessionDuration, normalizeSession, reportDates, savedAlertTotal, sessionsCsv, sessionSummary,
} from "./sessionReport.js";
import { useLocale } from "./useLocale.js";
import "./sessionReports.css";

const sessionStatus = { OPEN: "openSession", ENDED: "completed", UNKNOWN: "unknown" };
const alertLabels = {
  phone: "reportPhone", smoking: "reportSmoking", drowsy: "reportDrowsy",
  yawning: "yawn", distraction: "reportDistraction", high_risk: "monitorHighRisk",
  identity_lock: "reportIdentityLock", landmark_risk: "reportLandmarkRisk", other: "reportOther",
};

function expired(response) {
  return response.status === 401 || response.status === 403 && response.data?.code === "auth_session_required";
}

function SessionTime({ stamp, dates }) {
  return stamp === null ? "—" : <time dateTime={new Date(stamp).toISOString()}>{dates.format(stamp)}</time>;
}

function SessionSummary({ summary, number, t }) {
  const total = savedAlertTotal(summary.alerts);
  return <dl className="report-summary">
    <div><dt>{t("sessions")}</dt><dd>{number.format(summary.sessions)}</dd></div>
    <div>
      <dt>{t("durationKnown")}</dt><dd>{formatSessionDuration(summary.durationSeconds)}</dd>
      {summary.ended > summary.knownDurations && <small>{t("reportPartialDuration", {
        known: summary.knownDurations, ended: summary.ended,
      })}</small>}
    </div>
    <div><dt>{t("confirmedCounts")}</dt><dd>{total === null ? "—" : number.format(total)}</dd></div>
  </dl>;
}

function DailyAlertCounts({ days, number, t }) {
  const sortedDays = Object.entries(days).sort(([a], [b]) => b.localeCompare(a));
  const latest = sortedDays.slice(0, 7);
  if (latest.length === 0) return null;
  const maximum = Math.max(1, ...latest.map(([, count]) => count));
  return <section className="report-trend" data-testid="session-analytics">
    <h2>{t("reportDayCounts")}</h2>
    <ol>
      {latest.map(([day, count]) => <li key={day}>
        <time dateTime={day}>{day}</time>
        <span className="report-bar" aria-hidden="true"><span style={{ width: `${count / maximum * 100}%` }} /></span>
        <strong>{number.format(count)}</strong>
      </li>)}
    </ol>
    {sortedDays.length > latest.length && <p className="report-trend-limit">{t("reportTrendLimit")}</p>}
  </section>;
}

function SessionTable({ items, dates, number, onInspect, selectedId, t }) {
  return <div className="session-history-table">
    <table role="table" aria-label={t("reportsTitle")}>
      <thead role="rowgroup"><tr role="row">
        {["session", "started", "filter", "duration", "savedAlerts", "detail"].map(key =>
          <th key={key} role="columnheader" scope="col">{t(key)}</th>)}
      </tr></thead>
      <tbody role="rowgroup">
        {items.map(item => {
          const total = savedAlertTotal(item.alerts);
          return <tr key={item.id} role="row" data-session-id={item.id} data-selected={item.id === selectedId}>
            <td role="cell" className="report-session-id"><strong>#{item.id}</strong></td>
            <td role="cell" className="report-session-start"><span className="report-cell-label" aria-hidden="true">{t("started")}</span>
              <SessionTime stamp={item.started} dates={dates} />
            </td>
            <td role="cell" className="report-session-state"><span className="report-state" data-state={item.status}>{t(sessionStatus[item.status])}</span></td>
            <td role="cell"><span className="report-cell-label" aria-hidden="true">{t("duration")}</span>{formatSessionDuration(item.durationSeconds)}</td>
            <td role="cell"><span className="report-cell-label" aria-hidden="true">{t("savedAlerts")}</span>{total === null ? "—" : number.format(total)}</td>
            <td role="cell" className="report-table-action"><button type="button" className="button-secondary"
              aria-controls={item.id === selectedId ? "report-session-detail" : undefined}
              onClick={event => onInspect(item.id, event.currentTarget)}>
              {t("detail")} #{item.id} <ChevronRight size={15} aria-hidden="true" />
            </button></td>
          </tr>;
        })}
      </tbody>
    </table>
  </div>;
}

function SessionDetail({ id, detail, dates, number, onClose, onRetry, panelRef, includeInPrint, t }) {
  const item = detail?.id === id && detail.item;
  const failed = detail?.id === id && detail.state === "UNAVAILABLE";
  return <section id="report-session-detail" className="v7-session-detail" data-testid="session-detail"
    aria-labelledby="report-detail-title" data-in-print={includeInPrint} tabIndex={-1} ref={panelRef}>
    <header>
      <h2 id="report-detail-title">{t("reportSessionDetail", { id })}</h2>
      <button type="button" className="button-secondary" onClick={onClose} aria-label={t("reportCloseDetail")}>
        <X size={19} aria-hidden="true" />
      </button>
    </header>
    {item ? <>
      <dl className="report-detail-dates">
        <div><dt>{t("started")}</dt><dd><SessionTime stamp={item.started} dates={dates} /></dd></div>
        <div><dt>{t("ended")}</dt><dd><SessionTime stamp={item.ended} dates={dates} /></dd></div>
        <div><dt>{t("duration")}</dt><dd>{formatSessionDuration(item.durationSeconds)}</dd></div>
        <div><dt>{t("filter")}</dt><dd>{t(sessionStatus[item.status])}</dd></div>
      </dl>
      {Object.keys(item.alerts).length ? <dl className="report-alert-counts" aria-label={t("savedAlerts")}>
        {Object.entries(item.alerts).map(([type, count]) => <div key={type} data-alert-type={type}>
          <dt>{t(alertLabels[type])}</dt><dd>{number.format(count)}</dd>
        </div>)}
      </dl> : <p>{t("reportNoAlertCounts")}</p>}
    </> : <div className="report-feedback">
      <p role="status">{t(failed ? "reportDetailUnavailable" : "loading")}</p>
      {failed && <button type="button" className="button-secondary" onClick={onRetry}>{t("retry")}</button>}
    </div>}
  </section>;
}

export default function SessionReports({ apiBase, driverId, onAuthExpired, view = "sessions", closeRevision = 0 }) {
  const { t, localeTag } = useLocale();
  const dates = useMemo(() => reportDates(localeTag), [localeTag]);
  const number = useMemo(() => new Intl.NumberFormat(localeTag), [localeTag]);
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("ALL");
  const [result, setResult] = useState({ state: "LOADING", items: null, omitted: 0 });
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const panelRef = useRef(null);
  const openerRef = useRef(null);
  const searchRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    setResult(previous => ({ ...previous, state: "LOADING" }));
    const params = new URLSearchParams({ limit: "100", driver_id: String(driverId) });
    const fail = () => setResult(previous => ({ ...previous, state: "UNAVAILABLE" }));
    requestIdentityJson(`${apiBase}/api/driving/sessions?${params}`, {
      headers: dmsAuthHeaders(), cache: "no-store",
    }, { signal: controller.signal, timeoutMs: 5000 }).then(response => {
      if (controller.signal.aborted) return;
      if (expired(response)) { onAuthExpired(); return; }
      const rows = response.data?.sessions;
      if (!response.ok || !Array.isArray(rows)) { fail(); return; }
      const items = rows.map(normalizeSession).filter(Boolean);
      if (rows.length && !items.length) { fail(); return; }
      setResult({ state: "READY", items, omitted: rows.length - items.length });
    }).catch(() => { if (!controller.signal.aborted) fail(); });
    return () => controller.abort();
  }, [apiBase, driverId, onAuthExpired, retry, closeRevision]);

  useEffect(() => {
    if (selectedId === null) return;
    const controller = new AbortController();
    setDetail({ id: selectedId, state: "LOADING" });
    const fail = () => setDetail({ id: selectedId, state: "UNAVAILABLE" });
    requestIdentityJson(`${apiBase}/api/driving/session/${selectedId}`, {
      headers: dmsAuthHeaders(), cache: "no-store",
    }, { signal: controller.signal, timeoutMs: 5000 }).then(response => {
      if (controller.signal.aborted) return;
      if (expired(response)) { onAuthExpired(); return; }
      const item = response.ok && normalizeSession(response.data);
      if (item?.id === selectedId) setDetail({ id: selectedId, state: "READY", item });
      else fail();
    }).catch(() => { if (!controller.signal.aborted) fail(); });
    return () => controller.abort();
  }, [apiBase, selectedId, retry, closeRevision, onAuthExpired]);

  useEffect(() => {
    if (selectedId !== null) panelRef.current?.focus();
  }, [selectedId]);

  const filtered = useMemo(() => filterSessions(result.items || [], { query, status, dates }), [result.items, query, status, dates]);
  const summary = useMemo(() => sessionSummary(filtered, dates.dayKey), [filtered, dates]);
  const exportable = result.state === "READY" && filtered.length > 0;
  const reload = () => setRetry(count => count + 1);
  function clearFilters() { setQuery(""); setStatus("ALL"); }
  function inspect(id, button) {
    openerRef.current = button;
    if (id === selectedId) panelRef.current?.focus();
    else setSelectedId(id);
  }
  function closeDetail() {
    setSelectedId(null);
    setDetail(null);
    (openerRef.current?.isConnected ? openerRef.current : searchRef.current)?.focus();
  }
  function exportCsv() {
    if (!exportable) return;
    const url = URL.createObjectURL(new Blob([sessionsCsv(filtered)], { type: "text/csv;charset=utf-8" }));
    const download = document.createElement("a");
    download.href = url;
    download.download = "dms-session-report.csv";
    download.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <section className="cockpit-card v7-history" data-testid="v7-reports" aria-label={t(view)}>
    <h2 className="v7-print-heading">{t(view)}</h2>
    <header className="report-header">
      <div>
        {result.items && <strong>{t("reportRows", { matching: filtered.length, loaded: result.items.length })}</strong>}
        <p><CalendarClock size={16} aria-hidden="true" />{t("reportTimeZone", { zone: dates.timeZone })}</p>
      </div>
      <div className="report-actions">
        <button type="button" className="button-secondary" onClick={reload}
          aria-label={t("loadHistory")} disabled={result.state === "LOADING"}>
          <RefreshCw size={16} aria-hidden="true" />{t("reportRefresh")}
        </button>
        <button type="button" className="button-secondary" disabled={!exportable} onClick={exportCsv}>
          <Download size={16} aria-hidden="true" />{t("exportCsv")}
        </button>
        <button type="button" className="button-secondary" disabled={!exportable} onClick={() => window.print()}>
          <Printer size={16} aria-hidden="true" />{t("print")}
        </button>
      </div>
    </header>
    {result.state !== "READY" && <div className="report-feedback" role="status">
      <p>{t(result.state === "LOADING" ? "loading" : "reportUnavailable")}</p>
      {result.items && <small>{t("reportStale")}</small>}
    </div>}
    {result.items && <>
      <div className="report-filters">
        <label className="report-search">{t("reportSearchLabel")}
          <span><Search size={17} aria-hidden="true" />
            <input className="report-search-input" ref={searchRef} value={query} aria-label={t("search")}
              placeholder={t("reportSearchHint")} onChange={event => setQuery(event.target.value)} />
          </span>
        </label>
        <label>{t("filter")}
          <select value={status} onChange={event => setStatus(event.target.value)}>
            {Object.entries({ ALL: "all", ...sessionStatus }).map(([value, key]) => <option key={value} value={value}>{t(key)}</option>)}
          </select>
        </label>
        {(query || status !== "ALL") && <button type="button" className="button-secondary" onClick={clearFilters}>{t("reportClearFilters")}</button>}
      </div>
      {result.omitted > 0 && <p className="report-omitted" role="status">{t("reportInvalidRows", { count: result.omitted })}</p>}
      {view === "analytics" && filtered.length > 0 && <>
        <SessionSummary summary={summary} number={number} t={t} />
        <DailyAlertCounts days={summary.days} number={number} t={t} />
      </>}
      {selectedId !== null && <SessionDetail id={selectedId} detail={detail} dates={dates} number={number} t={t}
        includeInPrint={filtered.some(item => item.id === selectedId)}
        panelRef={panelRef} onClose={closeDetail} onRetry={reload} />}
      {filtered.length > 0 ? <SessionTable items={filtered} dates={dates} number={number} t={t} onInspect={inspect} selectedId={selectedId} />
        : <p className="report-feedback">{t(result.items.length ? "reportNoMatch" : "reportNothingSaved")}</p>}
      <details className="report-notes">
        <summary>{t("reportNotes")}</summary>
        <p>{t("recentOnly", { count: result.items.length })}</p>
        <p>{t("reportCountNote")}</p>
        <p>{t("noQualityHistory")}</p>
        <p>{t("reportCsvUtc")} {t("reportPrivacy")}</p>
      </details>
    </>}
  </section>;
}
