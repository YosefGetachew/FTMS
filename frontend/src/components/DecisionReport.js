import { useCallback, useEffect, useMemo, useState } from 'react';
import './DecisionReport.css';

import API from '../services/api';

const EMPTY_FILTERS = {
  from: '',
  to: '',
  dateBasis: 'travel',
  sector: '',
  status: '',
  country: '',
  funding: '',
  category: '',
};

const PRESETS = [
  { id: 'all', label: 'All time' },
  { id: 'month', label: 'This month' },
  { id: 'quarter', label: 'This quarter' },
  { id: 'year', label: 'This year' },
  { id: 'last12', label: 'Last 12 months' },
];

const toIso = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const presetRange = (id) => {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();

  switch (id) {
    case 'month':
      return { from: toIso(new Date(y, m, 1)), to: toIso(new Date(y, m + 1, 0)) };
    case 'quarter': {
      const q = Math.floor(m / 3) * 3;
      return { from: toIso(new Date(y, q, 1)), to: toIso(new Date(y, q + 3, 0)) };
    }
    case 'year':
      return { from: toIso(new Date(y, 0, 1)), to: toIso(new Date(y, 11, 31)) };
    case 'last12':
      return { from: toIso(new Date(y, m - 11, 1)), to: toIso(new Date(y, m + 1, 0)) };
    default:
      return { from: '', to: '' };
  }
};

const percent = (value) => `${Math.round(Number(value || 0) * 100)}%`;

const number = (value, digits = 0) =>
  value === null || value === undefined
    ? '-'
    : Number(value).toLocaleString('en-US', {
        maximumFractionDigits: digits,
        minimumFractionDigits: digits,
      });

const cleanParams = (filters) =>
  Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== '' && v !== null));

const readBlobError = async (error) => {
  const data = error?.response?.data;

  if (data instanceof Blob) {
    try {
      const parsed = JSON.parse(await data.text());
      return parsed.error;
    } catch {
      return null;
    }
  }

  return data?.error || null;
};

function DecisionReport() {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState('');

  const params = useMemo(() => cleanParams(filters), [filters]);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError('');

    try {
      const res = await API.get('/reports/decision-summary', { params });
      setReport(res.data);
    } catch (e) {
      setError(e?.response?.data?.error || 'The decision report could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [params]);

  useEffect(() => {
    const timer = setTimeout(loadReport, 250);
    return () => clearTimeout(timer);
  }, [loadReport]);

  const update = (name) => (event) =>
    setFilters((current) => ({ ...current, [name]: event.target.value }));

  const applyPreset = (id) =>
    setFilters((current) => ({ ...current, ...presetRange(id) }));

  const activePreset = useMemo(() => {
    const match = PRESETS.find((p) => {
      const range = presetRange(p.id);
      return range.from === filters.from && range.to === filters.to;
    });
    return match?.id || '';
  }, [filters.from, filters.to]);

  const download = async (format) => {
    setDownloading(format);
    setError('');

    try {
      const res = await API.get('/reports/decision-summary/export', {
        params: { ...params, format },
        responseType: 'blob',
      });

      const disposition = res.headers?.['content-disposition'] || '';
      const match = disposition.match(/filename="?([^"]+)"?/i);
      const fileName =
        match?.[1] || `FTMS_Travel_Decision_Report_${toIso(new Date())}.${format}`;

      const url = window.URL.createObjectURL(res.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => window.URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(
        (await readBlobError(e)) ||
          `The ${format === 'docx' ? 'Word' : 'Excel'} file could not be generated.`
      );
    } finally {
      setDownloading('');
    }
  };

  const o = report?.overview;
  const options = report?.options || {};
  const hasFilters = Object.keys(params).some((k) => k !== 'dateBasis');

  const kpis = o
    ? [
        { label: 'Travel requests', value: number(o.totalRequests), detail: `${number(o.uniqueTravelers)} travelers`, tone: 'blue' },
        { label: 'Approved', value: number(o.approved), detail: `${percent(o.approvalRate)} approval rate`, tone: 'green' },
        { label: 'Awaiting decision', value: number(o.awaitingDecision), detail: `${o.waitingOver14} waiting over 14 days`, tone: 'amber' },
        { label: 'Rejected', value: number(o.rejected), detail: 'Final rejections', tone: 'red' },
        { label: 'Abroad today', value: number(o.currentlyAbroad), detail: `${o.upcoming30} departing in 30 days`, tone: 'teal' },
        { label: 'Destinations', value: number(o.countries), detail: `${number(o.approvedTravelDays)} approved travel days`, tone: 'slate' },
        {
          label: 'Avg time to decision',
          value: o.avgDecisionDays === null ? '-' : `${number(o.avgDecisionDays, 1)} d`,
          detail: 'Submission to final decision',
          tone: 'slate',
        },
      ]
    : [];

  return (
    <section className="decision-report" aria-labelledby="decision-report-title">
      <div className="decision-report-head">
        <div>
          <span className="decision-report-eyebrow">Leadership report</span>
          <h2 id="decision-report-title">Travel Decision Report</h2>
          <p>
            Filter the travel requests, review the summary, and download it as a
            Word document or Excel workbook.
          </p>
        </div>

        <div className="decision-report-downloads">
          <button
            type="button"
            className="decision-btn word"
            onClick={() => download('docx')}
            disabled={!!downloading || loading}
          >
            {downloading === 'docx' ? 'Preparing…' : 'Download Word'}
          </button>
          <button
            type="button"
            className="decision-btn excel"
            onClick={() => download('xlsx')}
            disabled={!!downloading || loading}
          >
            {downloading === 'xlsx' ? 'Preparing…' : 'Download Excel'}
          </button>
        </div>
      </div>

      <div className="decision-report-presets" role="group" aria-label="Period">
        {PRESETS.map((p) => (
          <button
            type="button"
            key={p.id}
            className={activePreset === p.id ? 'active' : ''}
            onClick={() => applyPreset(p.id)}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="decision-report-filters">
        <label>
          <span>From</span>
          <input type="date" value={filters.from} onChange={update('from')} max={filters.to || undefined} />
        </label>
        <label>
          <span>To</span>
          <input type="date" value={filters.to} onChange={update('to')} min={filters.from || undefined} />
        </label>
        <label>
          <span>Date based on</span>
          <select value={filters.dateBasis} onChange={update('dateBasis')}>
            <option value="travel">Travel start date</option>
            <option value="submitted">Submission date</option>
          </select>
        </label>
        <label>
          <span>Sector</span>
          <select value={filters.sector} onChange={update('sector')}>
            <option value="">All sectors</option>
            {(options.sectors || []).map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Status</span>
          <select value={filters.status} onChange={update('status')}>
            <option value="">All statuses</option>
            {(options.statuses || []).map((s) => (
              <option key={s.key} value={s.key}>{s.name}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Destination</span>
          <select value={filters.country} onChange={update('country')}>
            <option value="">All destinations</option>
            {(options.countries || []).map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Funding</span>
          <select value={filters.funding} onChange={update('funding')}>
            <option value="">All funding</option>
            {(options.funding || []).map((f) => (
              <option key={f.key} value={f.key}>{f.name}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Traveler type</span>
          <select value={filters.category} onChange={update('category')}>
            <option value="">All types</option>
            {(options.categories || []).map((c) => (
              <option key={c.key} value={c.key}>{c.name}</option>
            ))}
          </select>
        </label>
        <div className="decision-report-filter-actions">
          <button type="button" onClick={() => setFilters(EMPTY_FILTERS)} disabled={!hasFilters}>
            Clear filters
          </button>
        </div>
      </div>

      {error && <div className="notice-error">{error}</div>}

      {!report && loading && <p className="decision-report-empty">Loading report…</p>}

      {report && (
        <div className={`decision-report-body${loading ? ' is-loading' : ''}`}>
          <div className="decision-kpis">
            {kpis.map((k) => (
              <div className={`decision-kpi ${k.tone}`} key={k.label}>
                <span>{k.label}</span>
                <strong>{k.value}</strong>
                <small>{k.detail}</small>
              </div>
            ))}
          </div>

          <div className="decision-insights">
            <h3>Key insights</h3>
            <ul>
              {report.insights.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          </div>

          <div className="decision-tables">
            <div className="decision-table-card">
              <h3>By sector</h3>
              <DecisionTable
                headers={['Sector / group', 'Requests', 'Approved', 'Open', 'Rejected']}
                rows={report.bySector.map((s) => [s.name, s.total, s.approved, s.pending + s.amended, s.rejected])}
              />
            </div>

            <div className="decision-table-card">
              <h3>Top destinations</h3>
              <DecisionTable
                headers={['Destination', 'Requests', 'Travelers', 'Approved']}
                rows={report.byCountry.slice(0, 10).map((c) => [c.name, c.total, c.travelers, c.approved])}
              />
            </div>

            <div className="decision-table-card">
              <h3>Pending by approval stage</h3>
              <DecisionTable
                headers={['Stage', 'Open', 'Avg days', 'Oldest']}
                rows={report.pendingByStage.map((p) => [p.name, p.count, number(p.avgWaitingDays, 1), p.oldestWaitingDays])}
                emptyText="No requests are waiting for a decision."
              />
            </div>

            <div className="decision-table-card">
              <h3>Status and funding</h3>
              <DecisionTable
                headers={['Status', 'Requests', 'Share']}
                rows={report.byStatus.map((s) => [s.name, s.count, percent(s.share)])}
              />
              <DecisionTable
                headers={['Funding', 'Requests', 'Share']}
                rows={report.byFunding.map((f) => [f.name, f.total, percent(f.share)])}
              />
            </div>
          </div>

          <p className="decision-report-footnote">
            The downloads also include traveler type, affiliate institutes, top
            sponsors, monthly trend, frequent travelers, the longest-waiting
            requests and the full traveler list ({number(report.rowCount)} requests).
          </p>
        </div>
      )}
    </section>
  );
}

function DecisionTable({ headers, rows, emptyText = 'No data for the selected filters.' }) {
  if (!rows.length) return <p className="decision-report-empty compact">{emptyText}</p>;

  return (
    <div className="decision-table-wrap">
      <table className="decision-table">
        <thead>
          <tr>
            {headers.map((h, i) => (
              <th key={h} className={i === 0 ? '' : 'num'}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row[0]}>
              {row.map((cell, i) => (
                <td key={headers[i]} className={i === 0 ? '' : 'num'}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default DecisionReport;
