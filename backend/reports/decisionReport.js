/*
  Decision-maker travel report.

  Reads travel requests (read-only), applies the filters chosen on the
  Reports page, and builds the summary used by the page preview and by the
  Word / Excel downloads.
*/

const fs = require('fs');
const path = require('path');
const { buildDocx, buildXlsx, pngSize } = require('./officeFiles');

const REPORT_ROLES = ['admin', 'super_admin', 'minister', 'office_head'];

const STAGE_LABELS = {
  expert_preparation: 'Expert Preparation',
  director_review: 'Lead Executive Officer Review',
  ceo_review: 'CEO Review',
  office_head_review: 'Office Head Review',
  lead_executive_review: 'Lead Executive Officer Review',
  project_coordinator_review: 'Project Coordinator Review',
  state_minister_review: 'State Minister Review',
  state_minister: 'State Minister Review',
  protocol_clearance: 'Protocol Clearance',
  office_head_final: 'Office Head Final Decision',
  minister_review: 'Minister Approval',
  pm_office_submission: 'Protocol Submission to PM Office',
  pm_office_followup: 'PM Office Follow-up',
  foreign_affairs_followup: 'PM Office Follow-up',
  completed: 'Completed',
};

const STATUS_LABELS = {
  approved: 'Approved',
  rejected: 'Rejected',
  pending: 'Pending decision',
  amended: 'Returned for amendment',
};

const STATUS_ORDER = ['approved', 'pending', 'amended', 'rejected'];

const CATEGORY_LABELS = {
  moa_staff: 'MoA Staff',
  affiliate: 'Affiliate Institute',
  project: 'Project Staff',
  advisor: 'Advisor',
};

const FUNDING_LABELS = {
  government: 'Government',
  non_government: 'Non-government',
  not_specified: 'Not specified',
};

const TRAVEL_STATE_LABELS = {
  upcoming: 'Approved, not yet departed',
  traveling: 'Currently abroad',
  returned: 'Returned',
};

const DAY_MS = 86400000;

/* ── Input ───────────────────────────────────────────────── */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const cleanDate = (value) => {
  const s = String(value || '').trim();
  if (!DATE_RE.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : s;
};

const cleanText = (value, max = 150) => {
  const s = String(value || '').trim();
  return s ? s.slice(0, max) : null;
};

const pick = (value, allowed) => (allowed.includes(value) ? value : null);

const parseFilters = (q = {}) => {
  let from = cleanDate(q.from);
  let to = cleanDate(q.to);
  if (from && to && from > to) [from, to] = [to, from];

  return {
    from,
    to,
    dateBasis: q.dateBasis === 'submitted' ? 'submitted' : 'travel',
    sector: cleanText(q.sector),
    status: pick(q.status, STATUS_ORDER),
    country: cleanText(q.country),
    funding: pick(q.funding, Object.keys(FUNDING_LABELS)),
    category: pick(q.category, Object.keys(CATEGORY_LABELS)),
  };
};

/* ── Data ────────────────────────────────────────────────── */

const SQL = `
  SELECT
    r.id,
    NULLIF(TRIM(r.full_name), '') AS full_name,
    LOWER(NULLIF(TRIM(r.email), '')) AS email,
    COALESCE(NULLIF(TRIM(r.position), ''), NULLIF(TRIM(u.position), '')) AS position,
    r.traveler_category,
    COALESCE(NULLIF(TRIM(r.organization_name), ''), NULLIF(TRIM(u.organization_name), '')) AS organization_name,
    COALESCE(NULLIF(TRIM(r.sector), ''), NULLIF(TRIM(u.sector), '')) AS sector_raw,
    COALESCE(NULLIF(TRIM(r.department), ''), NULLIF(TRIM(u.department), '')) AS department,
    NULLIF(TRIM(r.country), '') AS country,
    r.start_date,
    r.end_date,
    NULLIF(TRIM(r.purpose), '') AS purpose,
    NULLIF(TRIM(r.sponsor), '') AS sponsor,
    r.funding_source_type,
    COALESCE(NULLIF(TRIM(r.final_status), ''), 'pending') AS final_status,
    COALESCE(NULLIF(TRIM(r.current_stage), ''), 'expert_preparation') AS current_stage,
    r.created_at,
    r.last_decision_at,
    r.actual_departure_date,
    r.actual_return_date
  FROM requests r
  LEFT JOIN LATERAL (
    SELECT position, organization_name, sector, department
    FROM users
    WHERE LOWER(TRIM(users.email)) = LOWER(TRIM(r.email))
    ORDER BY id
    LIMIT 1
  ) u ON TRUE
  ORDER BY r.start_date DESC NULLS LAST, r.id DESC
`;

const toDay = (value) => {
  if (!value) return null;
  if (value instanceof Date) {
    // pg returns DATE columns as local-midnight Dates.
    return new Date(Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()));
  }
  const s = String(value).slice(0, 10);
  if (!DATE_RE.test(s)) return null;
  return new Date(`${s}T00:00:00Z`);
};

const isoDay = (d) => (d ? d.toISOString().slice(0, 10) : null);

const todayUtc = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
};

const categoryOf = (raw) => {
  const c = String(raw || '').toLowerCase();
  if (c.startsWith('affiliate')) return 'affiliate';
  if (c.startsWith('project')) return 'project';
  if (c === 'advisor') return 'advisor';
  return 'moa_staff';
};

const fundingOf = (type, sponsor) => {
  if (type === 'government') return 'government';
  if (type === 'non_government') return 'non_government';
  const s = String(sponsor || '').toLowerCase();
  if (s.includes('government')) return 'government';
  if (s) return 'non_government';
  return 'not_specified';
};

const titleCase = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/(^|[\s(/-])([a-z])/g, (_m, p, c) => p + c.toUpperCase());

const normalizeRow = (row, today) => {
  const category = categoryOf(row.traveler_category);
  const start = toDay(row.start_date);
  const end = toDay(row.end_date);
  const created = toDay(row.created_at);
  const decided = toDay(row.last_decision_at);
  const status = STATUS_LABELS[row.final_status] ? row.final_status : 'pending';

  let sector = row.sector_raw || 'Unassigned';
  if (category === 'affiliate') sector = 'Affiliate Institutes';

  let travelState = null;
  if (status === 'approved') {
    if (end && end < today) travelState = 'returned';
    else if (start && start <= today && (!end || end >= today)) travelState = 'traveling';
    else travelState = 'upcoming';
  }

  const days = start && end && end >= start ? Math.round((end - start) / DAY_MS) + 1 : null;
  const open = status === 'pending' || status === 'amended';

  return {
    id: row.id,
    name: row.full_name || 'Unknown traveler',
    travelerKey: row.email || (row.full_name || '').toLowerCase() || `#${row.id}`,
    position: row.position || '',
    category,
    organization: category === 'affiliate' ? row.organization_name || 'Unassigned organization' : 'Ministry of Agriculture',
    sector,
    department: row.department || '',
    country: row.country ? titleCase(row.country) : 'Not specified',
    start,
    end,
    days,
    purpose: row.purpose || '',
    sponsor: row.sponsor || '',
    funding: fundingOf(row.funding_source_type, row.sponsor),
    status,
    stage: row.current_stage,
    stageLabel: STAGE_LABELS[row.current_stage] || titleCase(String(row.current_stage).replace(/_/g, ' ')),
    created,
    decided,
    travelState,
    waitingDays: open && created ? Math.max(0, Math.round((today - created) / DAY_MS)) : null,
    decisionDays:
      (status === 'approved' || status === 'rejected') && created && decided && decided >= created
        ? Math.round((decided - created) / DAY_MS)
        : null,
  };
};

const matches = (r, f) => {
  const basis = f.dateBasis === 'submitted' ? r.created : r.start;
  if (f.from && (!basis || isoDay(basis) < f.from)) return false;
  if (f.to && (!basis || isoDay(basis) > f.to)) return false;
  if (f.sector && r.sector.toLowerCase() !== f.sector.toLowerCase()) return false;
  if (f.status && r.status !== f.status) return false;
  if (f.country && r.country.toLowerCase() !== f.country.toLowerCase()) return false;
  if (f.funding && r.funding !== f.funding) return false;
  if (f.category && r.category !== f.category) return false;
  return true;
};

/* ── Aggregation ─────────────────────────────────────────── */

const pct = (part, whole) => (whole ? part / whole : 0);
const pctText = (ratio) => `${Math.round(ratio * 100)}%`;

const groupBy = (rows, keyFn) => {
  const map = new Map();
  rows.forEach((r) => {
    const key = keyFn(r);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(r);
  });
  return map;
};

const statusBreakdown = (rows, keyFn) =>
  [...groupBy(rows, keyFn)]
    .map(([name, items]) => {
      const counts = { approved: 0, pending: 0, amended: 0, rejected: 0 };
      items.forEach((i) => {
        counts[i.status] += 1;
      });
      const decided = counts.approved + counts.rejected;
      return {
        name,
        total: items.length,
        travelers: new Set(items.map((i) => i.travelerKey)).size,
        ...counts,
        approvalRate: pct(counts.approved, decided),
        share: pct(items.length, rows.length),
      };
    })
    .sort((a, b) => b.total - a.total || String(a.name).localeCompare(String(b.name)));

const average = (values) => {
  const v = values.filter((x) => x !== null && x !== undefined);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

const median = (values) => {
  const v = values.filter((x) => x !== null && x !== undefined).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const summarize = (rows, filters, today) => {
  const counts = { approved: 0, pending: 0, amended: 0, rejected: 0 };
  rows.forEach((r) => {
    counts[r.status] += 1;
  });
  const decided = counts.approved + counts.rejected;
  const approved = rows.filter((r) => r.status === 'approved');
  const open = rows.filter((r) => r.status === 'pending' || r.status === 'amended');
  const in30 = new Date(today.getTime() + 30 * DAY_MS);

  const overview = {
    totalRequests: rows.length,
    uniqueTravelers: new Set(rows.map((r) => r.travelerKey)).size,
    approved: counts.approved,
    pending: counts.pending,
    amended: counts.amended,
    rejected: counts.rejected,
    awaitingDecision: open.length,
    approvalRate: pct(counts.approved, decided),
    currentlyAbroad: approved.filter((r) => r.travelState === 'traveling').length,
    upcoming30: approved.filter((r) => r.start && r.start >= today && r.start <= in30).length,
    countries: new Set(rows.filter((r) => r.country !== 'Not specified').map((r) => r.country)).size,
    sectors: new Set(rows.map((r) => r.sector)).size,
    approvedTravelDays: approved.reduce((sum, r) => sum + (r.days || 0), 0),
    avgTripDays: average(approved.map((r) => r.days)),
    avgDecisionDays: average(rows.map((r) => r.decisionDays)),
    waitingOver14: open.filter((r) => (r.waitingDays || 0) > 14).length,
  };

  const bySector = statusBreakdown(rows, (r) => r.sector);
  const byStatus = STATUS_ORDER.map((s) => ({
    key: s,
    name: STATUS_LABELS[s],
    count: counts[s],
    share: pct(counts[s], rows.length),
  }));

  const byCountry = statusBreakdown(rows, (r) => r.country).map((c) => {
    const items = rows.filter((r) => r.country === c.name && r.status === 'approved');
    return { ...c, approvedDays: items.reduce((s, r) => s + (r.days || 0), 0) };
  });

  const byFunding = [...groupBy(rows, (r) => r.funding)]
    .map(([key, items]) => ({
      key,
      name: FUNDING_LABELS[key],
      total: items.length,
      approved: items.filter((i) => i.status === 'approved').length,
      share: pct(items.length, rows.length),
    }))
    .sort((a, b) => b.total - a.total);

  const bySponsor = [...groupBy(rows.filter((r) => r.sponsor), (r) => titleCase(r.sponsor))]
    .map(([name, items]) => ({
      name,
      total: items.length,
      approved: items.filter((i) => i.status === 'approved').length,
      funding: FUNDING_LABELS[items[0].funding],
    }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
    .slice(0, 15);

  const byCategory = statusBreakdown(rows, (r) => CATEGORY_LABELS[r.category]);

  const byOrganization = statusBreakdown(
    rows.filter((r) => r.category === 'affiliate'),
    (r) => r.organization
  );

  const pendingByStage = [...groupBy(open, (r) => r.stageLabel)]
    .map(([name, items]) => {
      const waits = items.map((i) => i.waitingDays || 0);
      return {
        name,
        count: items.length,
        returned: items.filter((i) => i.status === 'amended').length,
        avgWaitingDays: average(waits),
        oldestWaitingDays: Math.max(...waits),
        over14: waits.filter((w) => w > 14).length,
      };
    })
    .sort((a, b) => b.count - a.count || b.oldestWaitingDays - a.oldestWaitingDays);

  const longestWaiting = [...open]
    .sort((a, b) => (b.waitingDays || 0) - (a.waitingDays || 0))
    .slice(0, 10);

  const travelState = Object.keys(TRAVEL_STATE_LABELS).map((key) => ({
    key,
    name: TRAVEL_STATE_LABELS[key],
    count: approved.filter((r) => r.travelState === key).length,
  }));

  const monthly = [...groupBy(rows.filter((r) => r.start), (r) => isoDay(r.start).slice(0, 7))]
    .map(([key, items]) => ({
      key,
      name: `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`,
      total: items.length,
      approved: items.filter((i) => i.status === 'approved').length,
      rejected: items.filter((i) => i.status === 'rejected').length,
      open: items.filter((i) => i.status === 'pending' || i.status === 'amended').length,
    }))
    .sort((a, b) => a.key.localeCompare(b.key));

  const frequentTravelers = [...groupBy(approved, (r) => r.travelerKey)]
    .filter(([, items]) => items.length >= 2)
    .map(([, items]) => ({
      name: items[0].name,
      position: items[0].position,
      sector: items[0].sector,
      trips: items.length,
      days: items.reduce((s, r) => s + (r.days || 0), 0),
      countries: [...new Set(items.map((i) => i.country))].join(', '),
    }))
    .sort((a, b) => b.trips - a.trips || b.days - a.days)
    .slice(0, 20);

  const insights = buildInsights({ overview, bySector, byCountry, pendingByStage, byFunding });

  return {
    generatedAt: new Date().toISOString(),
    filters,
    overview,
    insights,
    bySector,
    byStatus,
    byCountry,
    byFunding,
    bySponsor,
    byCategory,
    byOrganization,
    pendingByStage,
    longestWaiting,
    travelState,
    monthly,
    frequentTravelers,
  };
};

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const buildInsights = ({ overview: o, bySector, byCountry, pendingByStage, byFunding }) => {
  const out = [];
  if (!o.totalRequests) return ['No travel requests match the selected filters.'];

  out.push(
    `${plural(o.totalRequests, 'travel request')} from ${plural(o.uniqueTravelers, 'traveler')}; ${o.approved} approved, ${o.rejected} rejected and ${o.awaitingDecision} still open (approval rate ${pctText(o.approvalRate)} of decided requests).`
  );

  if (o.awaitingDecision) {
    const top = pendingByStage[0];
    out.push(
      `${plural(o.awaitingDecision, 'request')} await a decision${top ? `; the largest queue is ${top.name} (${top.count})` : ''}.${o.waitingOver14 ? ` ${plural(o.waitingOver14, 'request')} have waited more than 14 days since submission.` : ''}`
    );
  }

  const sector = bySector[0];
  if (sector) {
    out.push(`${sector.name} accounts for the most requests: ${sector.total} (${pctText(sector.share)} of the total).`);
  }

  const countries = byCountry.filter((c) => c.name !== 'Not specified').slice(0, 3);
  if (countries.length) {
    out.push(`Top destinations: ${countries.map((c) => `${c.name} (${c.total})`).join(', ')}.`);
  }

  const gov = byFunding.find((f) => f.key === 'government');
  if (gov) {
    out.push(`${pctText(gov.share)} of requests are government funded (${gov.total}); the rest are sponsored by other organizations or not specified.`);
  }

  if (o.currentlyAbroad || o.upcoming30) {
    out.push(`${plural(o.currentlyAbroad, 'approved traveler')} abroad today and ${o.upcoming30} departing in the next 30 days.`);
  }

  if (o.avgDecisionDays !== null) {
    out.push(`On average a final decision is made ${Math.round(o.avgDecisionDays)} days after submission.`);
  }

  return out;
};

const fetchDecisionReport = async (query, rawFilters) => {
  const filters = parseFilters(rawFilters);
  const today = todayUtc();
  const result = await query(SQL);
  const all = result.rows.map((row) => normalizeRow(row, today));
  const rows = all.filter((r) => matches(r, filters));

  const report = summarize(rows, filters, today);
  report.rows = rows;
  report.options = {
    sectors: [...new Set(all.map((r) => r.sector))].sort((a, b) => a.localeCompare(b)),
    countries: [...new Set(all.map((r) => r.country))].sort((a, b) => a.localeCompare(b)),
    statuses: STATUS_ORDER.map((key) => ({ key, name: STATUS_LABELS[key] })),
    funding: Object.entries(FUNDING_LABELS).map(([key, name]) => ({ key, name })),
    categories: Object.entries(CATEGORY_LABELS).map(([key, name]) => ({ key, name })),
  };
  return report;
};

/* ── Presentation helpers ────────────────────────────────── */

const fmtDate = (d) => {
  if (!d) return '-';
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return '-';
  return `${String(date.getUTCDate()).padStart(2, '0')} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
};

const fmtNum = (n, digits = 0) =>
  n === null || n === undefined ? '-' : Number(n).toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits });

const describeFilters = (f) => {
  const parts = [];
  const basis = f.dateBasis === 'submitted' ? 'Submitted' : 'Travel start';
  if (f.from && f.to) parts.push(`${basis} between ${fmtDate(new Date(`${f.from}T00:00:00Z`))} and ${fmtDate(new Date(`${f.to}T00:00:00Z`))}`);
  else if (f.from) parts.push(`${basis} on or after ${fmtDate(new Date(`${f.from}T00:00:00Z`))}`);
  else if (f.to) parts.push(`${basis} on or before ${fmtDate(new Date(`${f.to}T00:00:00Z`))}`);
  if (f.sector) parts.push(`Sector: ${f.sector}`);
  if (f.status) parts.push(`Status: ${STATUS_LABELS[f.status]}`);
  if (f.country) parts.push(`Destination: ${f.country}`);
  if (f.funding) parts.push(`Funding: ${FUNDING_LABELS[f.funding]}`);
  if (f.category) parts.push(`Traveler type: ${CATEGORY_LABELS[f.category]}`);
  return parts.length ? parts : ['All requests (no filters applied)'];
};

const periodLabel = (f) => {
  if (f.from || f.to) return describeFilters({ ...f, sector: null, status: null, country: null, funding: null, category: null })[0];
  return 'All dates';
};

const kpiItems = (o) => [
  { label: 'Total travel requests', value: fmtNum(o.totalRequests), detail: `${fmtNum(o.uniqueTravelers)} individual travelers` },
  { label: 'Approved', value: fmtNum(o.approved), detail: `${pctText(o.approvalRate)} approval rate` },
  { label: 'Awaiting decision', value: fmtNum(o.awaitingDecision), detail: `${o.amended} returned, ${o.waitingOver14} waiting over 14 days` },
  { label: 'Rejected', value: fmtNum(o.rejected), detail: 'Final rejections' },
  { label: 'Abroad today', value: fmtNum(o.currentlyAbroad), detail: `${o.upcoming30} departing in next 30 days` },
  { label: 'Destinations', value: fmtNum(o.countries), detail: `across ${fmtNum(o.sectors)} sectors / groups` },
  { label: 'Approved travel days', value: fmtNum(o.approvedTravelDays), detail: `avg ${fmtNum(o.avgTripDays, 1)} days per trip` },
  { label: 'Avg time to decision', value: o.avgDecisionDays === null ? '-' : `${fmtNum(o.avgDecisionDays, 1)} days`, detail: 'from submission to final decision' },
];

/* ── Ministry logo ───────────────────────────────────────── */

// Same logo the web app and the travel-request PDF use. The small asset is tried first.
const LOGO_CANDIDATES = [
  path.join(__dirname, '..', 'ministry-logo.png'),
  path.join(__dirname, '..', '..', 'frontend', 'src', 'assets', 'ministry-logo.png'),
  path.join(__dirname, '..', '..', 'frontend', 'public', 'ministry-logo.png'),
  path.join(__dirname, '..', '..', 'frontend', 'build', 'ministry-logo.png'),
];

let cachedLogo;

const loadLogo = () => {
  if (cachedLogo !== undefined) return cachedLogo;
  cachedLogo = null;

  for (const file of LOGO_CANDIDATES) {
    try {
      if (!fs.existsSync(file)) continue;
      const data = fs.readFileSync(file);
      const size = pngSize(data);
      if (size && size.width && size.height) {
        cachedLogo = { data, ratio: size.height / size.width };
        break;
      }
    } catch (error) {
      console.warn('Report logo could not be read:', file, error.message);
    }
  }

  if (!cachedLogo) console.warn('Ministry logo not found; reports will be generated without it.');
  return cachedLogo;
};

/* ── Word ────────────────────────────────────────────────── */

const DOCX_TRAVELER_LIMIT = 300;

const buildDecisionDocx = (report) => {
  const o = report.overview;
  const generated = fmtDate(new Date(report.generatedAt));
  const blocks = [];

  const logo = loadLogo();
  if (logo) {
    const widthIn = 2.1;
    blocks.push({
      type: 'image',
      data: logo.data,
      widthIn,
      heightIn: widthIn * logo.ratio,
      align: 'left',
      name: 'Ministry of Agriculture logo',
      description: 'Ministry of Agriculture logo',
    });
  }
  blocks.push({ type: 'title', text: 'Foreign Travel Decision Report' });
  blocks.push({ type: 'subtitle', text: `Ministry of Agriculture  |  ${periodLabel(report.filters)}  |  Generated ${generated}` });

  blocks.push({ type: 'heading', text: 'Report scope' });
  blocks.push({ type: 'bullets', items: describeFilters(report.filters) });

  blocks.push({ type: 'heading', text: 'Key figures' });
  blocks.push({ type: 'kpis', items: kpiItems(o) });

  blocks.push({ type: 'heading', text: 'Key insights' });
  blocks.push({ type: 'bullets', items: report.insights });

  blocks.push({ type: 'heading', text: 'Requests by status' });
  blocks.push({
    type: 'table',
    headers: ['Status', 'Requests', 'Share'],
    widths: [5638, 2000, 2000],
    align: ['left', 'right', 'right'],
    totalRow: true,
    rows: [
      ...report.byStatus.map((s) => [s.name, fmtNum(s.count), pctText(s.share)]),
      ['Total', fmtNum(o.totalRequests), '100%'],
    ],
  });

  blocks.push({ type: 'heading', text: 'Approved travel status', level: 2 });
  blocks.push({
    type: 'table',
    headers: ['Stage of travel', 'Travelers'],
    widths: [7638, 2000],
    align: ['left', 'right'],
    rows: report.travelState.map((t) => [t.name, fmtNum(t.count)]),
  });

  blocks.push({ type: 'heading', text: 'Travelers by sector' });
  blocks.push({
    type: 'table',
    headers: ['Sector / group', 'Requests', 'Travelers', 'Approved', 'Open', 'Rejected', 'Approval rate'],
    widths: [3038, 1000, 1100, 1100, 1000, 1100, 1300],
    align: ['left', 'right', 'right', 'right', 'right', 'right', 'right'],
    rows: report.bySector.map((s) => [s.name, s.total, s.travelers, s.approved, s.pending + s.amended, s.rejected, pctText(s.approvalRate)]),
  });

  blocks.push({ type: 'heading', text: 'Travelers by destination' });
  const countries = report.byCountry.slice(0, 25);
  blocks.push({
    type: 'table',
    headers: ['Destination', 'Requests', 'Travelers', 'Approved', 'Open', 'Approved days'],
    widths: [3438, 1200, 1200, 1200, 1200, 1400],
    align: ['left', 'right', 'right', 'right', 'right', 'right'],
    rows: countries.map((c) => [c.name, c.total, c.travelers, c.approved, c.pending + c.amended, c.approvedDays]),
  });
  if (report.byCountry.length > countries.length) {
    blocks.push({ type: 'paragraph', text: `Showing the top ${countries.length} of ${report.byCountry.length} destinations. The Excel file lists all of them.`, italic: true, color: '64748B' });
  }

  blocks.push({ type: 'heading', text: 'Pending requests by approval stage' });
  blocks.push({
    type: 'table',
    headers: ['Current stage', 'Open', 'Returned', 'Avg days waiting', 'Oldest (days)', 'Over 14 days'],
    widths: [3238, 1000, 1100, 1500, 1400, 1400],
    align: ['left', 'right', 'right', 'right', 'right', 'right'],
    rows: report.pendingByStage.map((p) => [p.name, p.count, p.returned, fmtNum(p.avgWaitingDays, 1), p.oldestWaitingDays, p.over14]),
    emptyText: 'No requests are waiting for a decision.',
  });

  if (report.longestWaiting.length) {
    blocks.push({ type: 'heading', text: 'Longest-waiting requests', level: 2 });
    blocks.push({
      type: 'table',
      headers: ['Traveler', 'Sector', 'Destination', 'Travel date', 'Stage', 'Days waiting'],
      widths: [2000, 1900, 1400, 1300, 2038, 1000],
      align: ['left', 'left', 'left', 'left', 'left', 'right'],
      rows: report.longestWaiting.map((r) => [r.name, r.sector, r.country, fmtDate(r.start), r.stageLabel, r.waitingDays]),
    });
  }

  blocks.push({ type: 'heading', text: 'Funding source' });
  blocks.push({
    type: 'table',
    headers: ['Funding', 'Requests', 'Approved', 'Share'],
    widths: [4638, 1700, 1700, 1600],
    align: ['left', 'right', 'right', 'right'],
    rows: report.byFunding.map((f) => [f.name, f.total, f.approved, pctText(f.share)]),
  });
  if (report.bySponsor.length) {
    blocks.push({ type: 'heading', text: 'Top sponsors', level: 2 });
    blocks.push({
      type: 'table',
      headers: ['Sponsor', 'Funding type', 'Requests', 'Approved'],
      widths: [4638, 2000, 1500, 1500],
      align: ['left', 'left', 'right', 'right'],
      rows: report.bySponsor.slice(0, 10).map((s) => [s.name, s.funding, s.total, s.approved]),
    });
  }

  blocks.push({ type: 'heading', text: 'Traveler type' });
  blocks.push({
    type: 'table',
    headers: ['Traveler type', 'Requests', 'Travelers', 'Approved', 'Open', 'Rejected'],
    widths: [3638, 1200, 1200, 1200, 1200, 1200],
    align: ['left', 'right', 'right', 'right', 'right', 'right'],
    rows: report.byCategory.map((c) => [c.name, c.total, c.travelers, c.approved, c.pending + c.amended, c.rejected]),
  });
  if (report.byOrganization.length) {
    blocks.push({ type: 'heading', text: 'Affiliate institutes', level: 2 });
    blocks.push({
      type: 'table',
      headers: ['Institute', 'Requests', 'Approved', 'Open', 'Rejected'],
      widths: [4838, 1200, 1200, 1200, 1200],
      align: ['left', 'right', 'right', 'right', 'right'],
      rows: report.byOrganization.map((c) => [c.name, c.total, c.approved, c.pending + c.amended, c.rejected]),
    });
  }

  blocks.push({ type: 'heading', text: 'Monthly trend (by travel start date)' });
  blocks.push({
    type: 'table',
    headers: ['Month', 'Requests', 'Approved', 'Rejected', 'Open'],
    widths: [3638, 1500, 1500, 1500, 1500],
    align: ['left', 'right', 'right', 'right', 'right'],
    rows: report.monthly.map((m) => [m.name, m.total, m.approved, m.rejected, m.open]),
  });

  if (report.frequentTravelers.length) {
    blocks.push({ type: 'heading', text: 'Frequent travelers (2+ approved trips)' });
    blocks.push({
      type: 'table',
      headers: ['Traveler', 'Position', 'Sector', 'Trips', 'Days', 'Destinations'],
      widths: [1900, 1700, 1800, 700, 700, 2838],
      align: ['left', 'left', 'left', 'right', 'right', 'left'],
      rows: report.frequentTravelers.map((t) => [t.name, t.position || '-', t.sector, t.trips, t.days, t.countries]),
    });
  }

  blocks.push({ type: 'pageBreak' });
  blocks.push({ type: 'heading', text: 'Traveler list' });
  const list = report.rows.slice(0, DOCX_TRAVELER_LIMIT);
  blocks.push({
    type: 'table',
    headers: ['Traveler', 'Sector', 'Destination', 'Dates', 'Purpose', 'Status'],
    widths: [1800, 1600, 1300, 1700, 2038, 1200],
    rows: list.map((r) => [
      r.position ? `${r.name} (${r.position})` : r.name,
      r.sector,
      r.country,
      `${fmtDate(r.start)} - ${fmtDate(r.end)}`,
      r.purpose.length > 160 ? `${r.purpose.slice(0, 157)}...` : r.purpose || '-',
      r.status === 'pending' || r.status === 'amended' ? `${STATUS_LABELS[r.status]} (${r.stageLabel})` : STATUS_LABELS[r.status],
    ]),
  });
  if (report.rows.length > list.length) {
    blocks.push({ type: 'paragraph', text: `Showing ${list.length} of ${report.rows.length} requests. The Excel file contains the full list.`, italic: true, color: '64748B' });
  }

  return buildDocx({
    title: 'Foreign Travel Decision Report',
    footerText: `FTMS Foreign Travel Decision Report  |  Generated ${generated}`,
    blocks,
  });
};

/* ── Excel ───────────────────────────────────────────────── */

const H = (v) => ({ v, s: 'header' });
const P = (v) => ({ v, t: 'percent' });
const D = (v) => (v ? { v, t: 'date' } : '');

const tableSheet = (name, title, headers, rows, widths, note) => {
  const head = [[{ v: title, s: 'title' }], [{ v: note || '', s: 'normal' }], [], headers.map(H)];
  return {
    name,
    rows: [...head, ...rows],
    widths,
    freezeRow: 4,
    autoFilter: rows.length ? { row: 3, cols: headers.length } : null,
  };
};

const buildDecisionXlsx = (report) => {
  const o = report.overview;
  const scope = describeFilters(report.filters);

  const logo = loadLogo();
  const logoWidthPx = 210;
  const logoHeightPx = logo ? Math.round(logoWidthPx * logo.ratio) : 0;
  // Leave empty rows (20 px each) under the logo so it does not cover the title.
  const logoRows = logo ? Array.from({ length: Math.ceil(logoHeightPx / 20) + 1 }, () => []) : [];

  const summaryRows = [
    ...logoRows,
    [{ v: 'Foreign Travel Decision Report', s: 'title' }],
    [`Ministry of Agriculture  |  Generated ${fmtDate(new Date(report.generatedAt))}`],
    [],
    [{ v: 'Report scope', s: 'subtitle' }],
    ...scope.map((s) => [s]),
    [],
    [H('Key figure'), H('Value'), H('Detail')],
    ...kpiItems(o).map((k) => [k.label, k.value, k.detail]),
    [],
    [{ v: 'Key insights', s: 'subtitle' }],
    ...report.insights.map((i) => [{ v: i, s: 'normal' }]),
    [],
    [H('Status'), H('Requests'), H('Share')],
    ...report.byStatus.map((s) => [s.name, s.count, P(s.share)]),
    [{ v: 'Total', s: 'bold' }, { v: o.totalRequests, s: 'bold' }, P(1)],
    [],
    [H('Approved travel'), H('Travelers')],
    ...report.travelState.map((t) => [t.name, t.count]),
  ];

  const sheets = [
    {
      name: 'Summary',
      rows: summaryRows,
      widths: [44, 18, 48],
      image: logo
        ? {
            data: logo.data,
            widthPx: logoWidthPx,
            heightPx: logoHeightPx,
            offsetX: 4,
            offsetY: 4,
            name: 'Ministry of Agriculture logo',
            description: 'Ministry of Agriculture logo',
          }
        : null,
    },
    tableSheet(
      'By Sector',
      'Travelers by sector',
      ['Sector / group', 'Requests', 'Travelers', 'Approved', 'Pending', 'Returned', 'Rejected', 'Approval rate', 'Share of total'],
      report.bySector.map((s) => [s.name, s.total, s.travelers, s.approved, s.pending, s.amended, s.rejected, P(s.approvalRate), P(s.share)]),
      [40, 11, 11, 11, 11, 11, 11, 14, 14],
      'Approval rate = approved / (approved + rejected).'
    ),
    tableSheet(
      'By Destination',
      'Travelers by destination country',
      ['Destination', 'Requests', 'Travelers', 'Approved', 'Pending', 'Returned', 'Rejected', 'Approved travel days', 'Share of total'],
      report.byCountry.map((c) => [c.name, c.total, c.travelers, c.approved, c.pending, c.amended, c.rejected, c.approvedDays, P(c.share)]),
      [30, 11, 11, 11, 11, 11, 11, 20, 14]
    ),
    tableSheet(
      'Pending by Stage',
      'Open requests by current approval stage',
      ['Current stage', 'Open requests', 'Returned for amendment', 'Avg days waiting', 'Oldest (days)', 'Waiting over 14 days'],
      report.pendingByStage.map((p) => [p.name, p.count, p.returned, Math.round((p.avgWaitingDays || 0) * 10) / 10, p.oldestWaitingDays, p.over14]),
      [36, 14, 22, 16, 14, 20],
      'Days waiting are counted from the submission date.'
    ),
    tableSheet(
      'Funding',
      'Funding source and sponsors',
      ['Funding source', 'Requests', 'Approved', 'Share of total'],
      report.byFunding.map((f) => [f.name, f.total, f.approved, P(f.share)]),
      [40, 12, 12, 14]
    ),
    tableSheet(
      'Traveler Type',
      'Requests by traveler type',
      ['Traveler type', 'Requests', 'Travelers', 'Approved', 'Pending', 'Returned', 'Rejected', 'Approval rate'],
      report.byCategory.map((c) => [c.name, c.total, c.travelers, c.approved, c.pending, c.amended, c.rejected, P(c.approvalRate)]),
      [34, 11, 11, 11, 11, 11, 11, 14]
    ),
    tableSheet(
      'Monthly Trend',
      'Monthly trend by travel start date',
      ['Month', 'Requests', 'Approved', 'Rejected', 'Open'],
      report.monthly.map((m) => [m.name, m.total, m.approved, m.rejected, m.open]),
      [18, 12, 12, 12, 12]
    ),
    tableSheet(
      'Frequent Travelers',
      'Travelers with 2 or more approved trips',
      ['Traveler', 'Position', 'Sector', 'Approved trips', 'Travel days', 'Destinations'],
      report.frequentTravelers.map((t) => [t.name, t.position, t.sector, t.trips, t.days, t.countries]),
      [30, 28, 32, 14, 12, 50]
    ),
    tableSheet(
      'Traveler List',
      'All requests in this report',
      ['Request ID', 'Traveler', 'Position', 'Traveler type', 'Sector / group', 'Organization', 'Department', 'Destination', 'Start date', 'End date', 'Days', 'Purpose', 'Sponsor', 'Funding', 'Status', 'Current stage', 'Submitted', 'Days waiting'],
      report.rows.map((r) => [
        r.id,
        r.name,
        r.position,
        CATEGORY_LABELS[r.category],
        r.sector,
        r.organization,
        r.department,
        r.country,
        D(r.start),
        D(r.end),
        r.days ?? '',
        r.purpose,
        r.sponsor,
        FUNDING_LABELS[r.funding],
        STATUS_LABELS[r.status],
        r.stageLabel,
        D(r.created),
        r.waitingDays ?? '',
      ]),
      [11, 28, 26, 18, 30, 30, 26, 18, 12, 12, 7, 50, 30, 16, 22, 30, 12, 13]
    ),
  ];

  // Sponsors go under the funding table on the same sheet.
  if (report.bySponsor.length) {
    const funding = sheets[4];
    funding.rows.push([], [{ v: 'Top sponsors', s: 'subtitle' }], [H('Sponsor'), H('Requests'), H('Approved'), H('Funding type')]);
    report.bySponsor.forEach((s) => funding.rows.push([s.name, s.total, s.approved, s.funding]));
    funding.autoFilter = null;
  }

  // Affiliate institutes go under the traveler type table.
  if (report.byOrganization.length) {
    const type = sheets[5];
    type.rows.push([], [{ v: 'Affiliate institutes', s: 'subtitle' }], [H('Institute'), H('Requests'), H('Travelers'), H('Approved'), H('Pending'), H('Returned'), H('Rejected')]);
    report.byOrganization.forEach((c) => type.rows.push([c.name, c.total, c.travelers, c.approved, c.pending, c.amended, c.rejected]));
    type.autoFilter = null;
  }

  // Longest-waiting requests under the stage table.
  if (report.longestWaiting.length) {
    const stage = sheets[3];
    stage.rows.push([], [{ v: 'Longest-waiting requests', s: 'subtitle' }], [H('Traveler'), H('Sector'), H('Destination'), H('Travel start'), H('Current stage'), H('Days waiting')]);
    report.longestWaiting.forEach((r) => stage.rows.push([r.name, r.sector, r.country, D(r.start), r.stageLabel, r.waitingDays]));
    stage.autoFilter = null;
  }

  return buildXlsx({ title: 'Foreign Travel Decision Report', sheets });
};

/* ── JSON for the page ───────────────────────────────────── */

const toClientJson = (report) => {
  const { rows, ...rest } = report;
  return {
    ...rest,
    longestWaiting: report.longestWaiting.map((r) => ({
      id: r.id,
      name: r.name,
      sector: r.sector,
      country: r.country,
      start: isoDay(r.start),
      stage: r.stageLabel,
      waitingDays: r.waitingDays,
    })),
    rowCount: rows.length,
  };
};

const exportFileName = (format) => {
  const stamp = new Date().toISOString().slice(0, 10);
  return `FTMS_Travel_Decision_Report_${stamp}.${format}`;
};

module.exports = {
  REPORT_ROLES,
  fetchDecisionReport,
  buildDecisionDocx,
  buildDecisionXlsx,
  toClientJson,
  exportFileName,
  // exported for tests
  parseFilters,
  normalizeRow,
  summarize,
  matches,
  todayUtc,
};
