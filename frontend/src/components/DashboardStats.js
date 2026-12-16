import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import API from "../services/api";
import "./DashboardStats.css";

// The world map data is large, so it loads after the rest of the dashboard.
const TravelDestinationMap = lazy(() => import("./destinationMap/TravelDestinationMap"));

const ROLE_LABELS = {
  admin: "Administrator",
  super_admin: "System Administrator",
  chief_executive_officer: "CEO",
  ceo: "CEO",
  director_general: "Director General",
  lead_executive_officer: "Lead Executive Officer",
  lead_executive: "Lead Executive Officer",
  office_head: "Office Head",
  pm_office: "PM Office",
  project_coordinator: "Project Coordinator",
  state_minister: "State Minister",
};

const STATUS_COLORS = {
  approved: "#169c55",
  pending: "#e78b00",
  rejected: "#d94d62",
  amended: "#5f6f89",
};

const BAR_COLORS = ["#0f766e", "#1769e0", "#e68a00", "#a645c7", "#e34b74"];
const APPROVED_TRAVEL_COLORS = ["#16834a", "#229d5b", "#38b96e", "#60c982", "#8bd99f"];
const APPROVED_TRAVELER_COLORS = ["#1d65d8", "#287de8", "#4395f1", "#65aaee", "#8cbee9"];

const getRoleLabel = (role) =>
  ROLE_LABELS[role] ||
  String(role || "Traveler")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

const getScopeLabel = (user) => {
  if (["admin", "super_admin"].includes(user?.role)) {
    return "Ministry-wide travel activity";
  }

  if (user?.role === "protocol") return "Protocol clearance and follow-up";
  if (user?.role === "pm_office") return "PM Office travel decisions";
  if (user?.role === "minister") return "Ministerial decision overview";
  if (user?.role === "office_head") return "Office Head review overview";
  if (user?.sector) return user.sector;

  return "Your travel workspace";
};

const formatDashboardDate = (value) => {
  if (!value) return "Travel date unavailable";

  return new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

const formatStageLabel = (value) =>
  String(value || "Pending decision")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

function SectorBarChart({ rows, dataKey, valueLabel, colors, onSelect }) {
  return (
    <ResponsiveContainer width="100%" height={310}>
      <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 26, left: 8, bottom: 0 }}>
        <CartesianGrid horizontal={false} stroke="#e2e8f0" strokeDasharray="3 3" />
        <XAxis type="number" allowDecimals={false} hide />
        <YAxis
          type="category"
          dataKey="sector"
          width={150}
          tick={{ fontSize: 12, fill: "#36485d" }}
        />
        <Tooltip formatter={(value) => [value, valueLabel]} />
        <Bar
          dataKey={dataKey}
          radius={[0, 6, 6, 0]}
          cursor={onSelect ? "pointer" : "default"}
          onClick={(entry) => onSelect?.(entry?.payload || entry)}
        >
          {rows.map((item, index) => (
            <Cell key={item.sector} fill={colors[index % colors.length]} />
          ))}
          <LabelList dataKey={dataKey} position="right" fill="#1e293b" fontWeight={700} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function DashboardStats({ setActivePage }) {
  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "{}");
    } catch (_error) {
      return {};
    }
  }, []);

  const role = user?.role || "traveler";
  const canOpenReports = ["admin", "super_admin", "office_head", "minister"].includes(role);
  const [stats, setStats] = useState({
    totalRequests: 0,
    approvedRequests: 0,
    pendingRequests: 0,
    rejectedRequests: 0,
    requestTypeCounts: {},
  });
  const [monthlyRows, setMonthlyRows] = useState([]);
  const [sectorRows, setSectorRows] = useState([]);
  const [approvedSectorRows, setApprovedSectorRows] = useState([]);
  const [overdueSummary, setOverdueSummary] = useState({ count: 0, requests: [] });
  const [abroadCount, setAbroadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [mapRefreshKey, setMapRefreshKey] = useState(0);

  const fetchDashboardData = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const [
        statsResponse,
        sectorResponse,
        approvedSectorResponse,
        overdueResponse,
        monthlyResponse,
        abroadResponse,
      ] =
        await Promise.all([
          API.get(`/stats?role=${role}`),
          API.get(`/dashboard/pending-by-sector?role=${role}&id=${user?.id || ""}`),
          API.get(`/dashboard/approved-by-sector?role=${role}`),
          API.get(`/dashboard/overdue-requests?role=${role}`),
          API.get("/reports/monthly-requests").catch(() => ({ data: [] })),
          API.get("/reports/currently-abroad").catch(() => ({ data: { total: 0 } })),
        ]);

      setStats((current) => ({ ...current, ...(statsResponse.data || {}) }));
      setSectorRows(
        (sectorResponse.data || [])
          .map((item) => ({
            sector: item.sector || "Unassigned",
            pending_count: Number(item.pending_count || 0),
          }))
          .sort((first, second) => second.pending_count - first.pending_count)
      );
      setApprovedSectorRows(
        (approvedSectorResponse.data || [])
          .map((item) => ({
            sector: item.sector || "Unassigned",
            approved_travel_count: Number(item.approved_travel_count || 0),
            approved_traveler_count: Number(item.approved_traveler_count || 0),
            frequent_traveler_count: Number(item.frequent_traveler_count || 0),
          }))
          .sort((first, second) => second.approved_travel_count - first.approved_travel_count)
      );
      setOverdueSummary({
        count: Number(overdueResponse.data?.count || 0),
        requests: overdueResponse.data?.requests || [],
      });
      setMonthlyRows(monthlyResponse.data || []);
      setAbroadCount(Number(abroadResponse.data?.total || 0));
      setLastUpdated(new Date());
    } catch (requestError) {
      setError(
        requestError?.response?.data?.error ||
          "Unable to load the travel dashboard. Please refresh and try again."
      );
    } finally {
      setLoading(false);
    }
  }, [role, user?.id]);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  const dashboardData = useMemo(() => {
    const approved = Number(stats.approvedRequests || 0);
    const pending = Number(stats.pendingRequests || 0);
    const rejected = Number(stats.rejectedRequests || 0);
    const total = Number(stats.totalRequests || approved + pending + rejected);
    const completed = approved + rejected;
    const approvalRate = completed ? Math.round((approved / completed) * 100) : 0;
    const pendingShare = total ? Math.round((pending / total) * 100) : 0;
    const travelerTypes = stats.requestTypeCounts || {};

    return {
      total,
      approved,
      pending,
      rejected,
      approvalRate,
      pendingShare,
      statusChart: [
        { name: "Approved", key: "approved", value: approved },
        { name: "Pending", key: "pending", value: pending },
        { name: "Rejected", key: "rejected", value: rejected },
      ].filter((item) => item.value > 0),
      travelerTypes: [
        { label: "Project staff", value: Number(travelerTypes.projectStaff || 0) },
        { label: "Advisors", value: Number(travelerTypes.advisor || 0) },
        { label: "Lead executive staff", value: Number(travelerTypes.leadExecutiveStaff || 0) },
        { label: "Affiliate institute", value: Number(travelerTypes.affiliateInstitute || 0) },
      ],
    };
  }, [stats]);

  const frequentTravelerSectorRows = useMemo(
    () => approvedSectorRows.filter((item) => item.frequent_traveler_count > 0),
    [approvedSectorRows]
  );

  const goToRequests = (filter) => {
    if (!setActivePage) return;

    if (filter) {
      sessionStorage.setItem("ftmsRequestViewFilter", JSON.stringify(filter));
    } else {
      sessionStorage.removeItem("ftmsRequestViewFilter");
    }

    setActivePage("submitted-requests");
  };

  const metricCards = [
    {
      label: "All Travel Requests",
      value: dashboardData.total,
      detail: "Every travel request in the system",
      tone: "teal",
      onClick: () => goToRequests({ scope: "all", label: "All Travel Requests" }),
    },
    {
      label: "Approved Requests",
      value: dashboardData.approved,
      detail: `${dashboardData.approvalRate}% of decided requests approved`,
      tone: "green",
      onClick: () =>
        goToRequests({ scope: "historical", status: "approved", label: "Approved Travel" }),
    },
    {
      label: "Awaiting a Decision",
      value: dashboardData.pending,
      detail: "Travel requests waiting for an approver",
      tone: "amber",
      onClick: () =>
        goToRequests({ scope: "active", status: "pending", label: "Pending Decisions" }),
    },
    {
      label: "Not Decided on Time",
      value: overdueSummary.count,
      detail: "Travel start date passed without a decision",
      tone: "alert",
      onClick: () =>
        goToRequests({
          scope: "active",
          status: "pending",
          overdue: true,
          label: "Overdue Travel Decisions",
        }),
    },
    {
      label: "Not Approved",
      value: dashboardData.rejected,
      detail: "Travel requests not approved",
      tone: "rose",
      onClick: () =>
        goToRequests({ scope: "historical", status: "rejected", label: "Rejected Requests" }),
    },
    {
      label: "Staff Abroad Today",
      value: abroadCount,
      detail: "Approved staff within their travel dates",
      tone: "blue",
      onClick: () => setActivePage?.(canOpenReports ? "reports" : "travel-status"),
    },
  ];

  const actionItems = [
    {
      label: role === "traveler" ? "My travel requests" : "Review travel requests",
      detail:
        role === "traveler"
          ? "View submitted requests and saved drafts."
          : `${dashboardData.pending} request(s) are waiting in workflow.`,
      action: "Open requests",
      onClick: () => goToRequests(),
    },
    {
      label: "New travel request",
      detail: "Register a planned foreign travel request.",
      action: "Create request",
      onClick: () => setActivePage?.("travel-request"),
      hidden: ["minister", "pm_office"].includes(role),
    },
    {
      label: "Travel reports",
      detail: "Review status, trends, and staff abroad.",
      action: "View reports",
      onClick: () => setActivePage?.("reports"),
      hidden: !canOpenReports,
    },
  ].filter((item) => !item.hidden);

  const updatedAt = lastUpdated
    ? lastUpdated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "Not refreshed";

  const overdueOverview = useMemo(() => {
    const visibleRequests = overdueSummary.requests || [];
    const oldestDays = visibleRequests.reduce(
      (highest, request) => Math.max(highest, Number(request.days_overdue || 0)),
      0
    );

    return {
      oldestDays,
      remaining: Math.max(overdueSummary.count - visibleRequests.length, 0),
    };
  }, [overdueSummary]);

  return (
    <main className="dashboard-v2">
      <header className="dashboard-v2-header">
        <div>
          <span className="dashboard-v2-eyebrow">Travel operations</span>
          <h1>Foreign Travel Dashboard</h1>
          <p>{getScopeLabel(user)}</p>
        </div>

        <div className="dashboard-v2-header-actions">
          <span className="dashboard-v2-role">{getRoleLabel(role)}</span>
          <button
            type="button"
            onClick={() => {
              setMapRefreshKey((key) => key + 1);
              fetchDashboardData();
            }}
            disabled={loading}
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </header>

      {error && <div className="notice-error">{error}</div>}

      <section className="dashboard-v2-command" aria-label="Current travel workload">
        <div>
          <span>Decision focus</span>
          <strong>
            {dashboardData.pending > 0
              ? `${dashboardData.pending} request(s) need a decision`
              : "No travel request is waiting for a decision"}
          </strong>
          <small>Data refreshed at {updatedAt}</small>
        </div>

        <div className="dashboard-v2-command-stats">
          <span>
            <strong>{dashboardData.approvalRate}%</strong>
            Approval rate
          </span>
          <span>
            <strong>{dashboardData.pendingShare}%</strong>
            Pending share
          </span>
          <span>
            <strong>{sectorRows.length}</strong>
            Sectors active
          </span>
        </div>

        <button type="button" onClick={() => goToRequests({ scope: "active", status: "pending" })}>
          Review pending travel
        </button>
      </section>

      <section className="dashboard-v2-kpis" aria-label="Travel summary">
        {metricCards.map((item) => (
          <button
            type="button"
            className={`dashboard-v2-kpi ${item.tone}`}
            key={item.label}
            onClick={item.onClick}
          >
            <span>{item.label}</span>
            <strong>{loading ? "-" : item.value}</strong>
            <small>{item.detail}</small>
            <i aria-hidden="true" />
          </button>
        ))}
      </section>

      <section className="dashboard-v2-grid">
        <article className="dashboard-v2-panel dashboard-v2-status-panel">
          <div className="dashboard-v2-panel-heading">
            <div>
              <h2>Travel Request Status</h2>
              <p>Current workload by final decision.</p>
            </div>
            <span>{dashboardData.total} total</span>
          </div>

          {loading ? (
            <div className="dashboard-v2-empty">Loading status summary...</div>
          ) : dashboardData.statusChart.length === 0 ? (
            <div className="dashboard-v2-empty">No travel request data is available yet.</div>
          ) : (
            <div className="dashboard-v2-donut-layout">
              <ResponsiveContainer width="100%" height={250}>
                <PieChart>
                  <Pie
                    data={dashboardData.statusChart}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius="58%"
                    outerRadius="83%"
                    paddingAngle={3}
                    stroke="none"
                  >
                    {dashboardData.statusChart.map((item) => (
                      <Cell key={item.key} fill={STATUS_COLORS[item.key]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(value) => [value, "Requests"]} />
                </PieChart>
              </ResponsiveContainer>

              <div className="dashboard-v2-donut-center" aria-hidden="true">
                <strong>{dashboardData.total}</strong>
                <span>Requests</span>
              </div>

              <div className="dashboard-v2-status-list">
                {dashboardData.statusChart.map((item) => (
                  <button
                    type="button"
                    key={item.key}
                    onClick={() =>
                      goToRequests({
                        scope: item.key === "pending" ? "active" : "historical",
                        status: item.key,
                        label: `${item.name} Travel Requests`,
                      })
                    }
                  >
                    <i style={{ backgroundColor: STATUS_COLORS[item.key] }} />
                    <span>{item.name}</span>
                    <strong>{item.value}</strong>
                  </button>
                ))}
              </div>
            </div>
          )}
        </article>

        <article className="dashboard-v2-panel dashboard-v2-trend-panel">
          <div className="dashboard-v2-panel-heading">
            <div>
              <h2>Approved Travel Trend</h2>
              <p>Approved foreign travel by start month.</p>
            </div>
            <span>Monthly</span>
          </div>

          {loading ? (
            <div className="dashboard-v2-empty">Loading travel trend...</div>
          ) : monthlyRows.length === 0 ? (
            <div className="dashboard-v2-empty">No approved travel trend is available yet.</div>
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={monthlyRows} margin={{ top: 18, right: 16, left: -22, bottom: 4 }}>
                <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="3 3" />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: "#526275" }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: "#526275" }} />
                <Tooltip formatter={(value) => [value, "Approved travel"]} />
                <Line
                  type="monotone"
                  dataKey="total"
                  name="Approved travel"
                  stroke="#1769e0"
                  strokeWidth={3}
                  dot={{ r: 4, fill: "#ffffff", stroke: "#1769e0", strokeWidth: 3 }}
                  activeDot={{ r: 6 }}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </article>

      </section>

      <Suspense
        fallback={
          <article className="dashboard-v2-panel destination-map-panel">
            <div className="dashboard-v2-empty">Loading destination map...</div>
          </article>
        }
      >
        <TravelDestinationMap refreshKey={mapRefreshKey} />
      </Suspense>

      <section className="dashboard-v2-sector-grid" aria-label="Travel activity by sector">
        <article className="dashboard-v2-panel dashboard-v2-sector-panel">
          <div className="dashboard-v2-panel-heading">
            <div>
              <h2>Pending Decisions by Sector</h2>
              <p>Where approval action is currently needed.</p>
            </div>
            <button type="button" onClick={() => goToRequests({ scope: "active", status: "pending" })}>
              Open queue
            </button>
          </div>

          {loading ? (
            <div className="dashboard-v2-empty">Loading sector workload...</div>
          ) : sectorRows.length === 0 ? (
            <div className="dashboard-v2-empty">No pending sector workload right now.</div>
          ) : (
            <SectorBarChart
              rows={sectorRows}
              dataKey="pending_count"
              valueLabel="Pending decisions"
              colors={BAR_COLORS}
              onSelect={() => goToRequests({ scope: "active", status: "pending" })}
            />
          )}
        </article>

        <article className="dashboard-v2-panel dashboard-v2-sector-panel">
          <div className="dashboard-v2-panel-heading">
            <div>
              <h2>Approved Travel by Sector</h2>
              <p>Approved travel requests recorded by sector.</p>
            </div>
            <span>{dashboardData.approved} approved</span>
          </div>

          {loading ? (
            <div className="dashboard-v2-empty">Loading approved travel...</div>
          ) : approvedSectorRows.length === 0 ? (
            <div className="dashboard-v2-empty">No approved travel is available by sector yet.</div>
          ) : (
            <SectorBarChart
              rows={approvedSectorRows}
              dataKey="approved_travel_count"
              valueLabel="Approved travel requests"
              colors={APPROVED_TRAVEL_COLORS}
              onSelect={() =>
                goToRequests({
                  scope: "historical",
                  status: "approved",
                  label: "Approved Travel",
                })
              }
            />
          )}
        </article>

        <article className="dashboard-v2-panel dashboard-v2-sector-panel">
          <div className="dashboard-v2-panel-heading">
            <div>
              <h2>Frequent Travelers by Sector</h2>
              <p>Travelers with two or more approved travel requests.</p>
            </div>
            <span>2+ approved trips</span>
          </div>

          {loading ? (
            <div className="dashboard-v2-empty">Loading frequent traveler activity...</div>
          ) : frequentTravelerSectorRows.length === 0 ? (
            <div className="dashboard-v2-empty">No frequent traveler activity is available by sector yet.</div>
          ) : (
            <SectorBarChart
              rows={frequentTravelerSectorRows}
              dataKey="frequent_traveler_count"
              valueLabel="Frequent travelers"
              colors={APPROVED_TRAVELER_COLORS}
              onSelect={(sectorRow) =>
                goToRequests({
                  scope: "historical",
                  status: "approved",
                  frequentTraveler: true,
                  sector: sectorRow?.sector,
                  label: sectorRow?.sector
                    ? `Frequent Travelers: ${sectorRow.sector}`
                    : "Frequent Travelers",
                })
              }
            />
          )}
        </article>
      </section>

      <article className="dashboard-v2-panel dashboard-v2-mix-panel">
        <div className="dashboard-v2-panel-heading">
          <div>
            <h2>Traveler Mix</h2>
            <p>Requests by registered traveler structure.</p>
          </div>
        </div>

        <div className="dashboard-v2-mix-list">
          {dashboardData.travelerTypes.map((item) => {
            const share = dashboardData.total
              ? Math.round((item.value / dashboardData.total) * 100)
              : 0;

            return (
              <div key={item.label}>
                <span>{item.label}</span>
                <strong>{loading ? "-" : item.value}</strong>
                <i><b style={{ width: `${share}%` }} /></i>
                <small>{share}% of all requests</small>
              </div>
            );
          })}
        </div>
      </article>

      <section className="dashboard-v2-actions" aria-label="Common actions">
        <div>
          <span>Quick actions</span>
          <h2>Continue your work</h2>
        </div>

        <div>
          {actionItems.map((item) => (
            <button type="button" key={item.label} onClick={item.onClick}>
              <span>{item.label}</span>
              <small>{item.detail}</small>
              <strong>{item.action}</strong>
            </button>
          ))}
        </div>
      </section>

      {!loading && overdueSummary.count > 0 && (
        <section className="dashboard-v2-overdue-alert" aria-label="Travel decisions not made on time">
          <div className="dashboard-v2-overdue-summary">
            <span>Travel date passed without a decision</span>
            <strong>{overdueSummary.count}</strong>
            <div>
              <h2>Travel decisions not made on time</h2>
              <p>These pending requests need an immediate decision.</p>
            </div>
            {overdueOverview.oldestDays > 0 && (
              <small>Oldest request: {overdueOverview.oldestDays} day{overdueOverview.oldestDays === 1 ? "" : "s"} overdue</small>
            )}
            <button
              type="button"
              className="dashboard-v2-overdue-open"
              onClick={() =>
                goToRequests({
                  scope: "active",
                  status: "pending",
                  overdue: true,
                  label: "Travel Decisions Not Made on Time",
                })
              }
            >
              Review overdue travel
            </button>
          </div>

          <div className="dashboard-v2-overdue-queue">
            <div className="dashboard-v2-overdue-list-header" aria-hidden="true">
              <span>Traveler</span>
              <span>Planned travel</span>
              <span>Pending at</span>
              <span>Delay</span>
            </div>

            <div className="dashboard-v2-overdue-list">
              {overdueSummary.requests.map((request) => (
                <button
                  type="button"
                  key={request.id}
                  onClick={() =>
                    goToRequests({
                      scope: "active",
                      status: "pending",
                      overdue: true,
                      label: "Travel Decisions Not Made on Time",
                    })
                  }
                >
                  <span className="dashboard-v2-overdue-traveler">
                    <strong>#{request.id} {request.full_name}</strong>
                    <small>{request.sector || "Unassigned"}</small>
                  </span>
                  <span className="dashboard-v2-overdue-date">{formatDashboardDate(request.start_date)}</span>
                  <span className="dashboard-v2-overdue-stage">{formatStageLabel(request.current_stage)}</span>
                  <b>{request.days_overdue}d overdue</b>
                </button>
              ))}
            </div>

            {overdueOverview.remaining > 0 && (
              <button
                type="button"
                className="dashboard-v2-overdue-more"
                onClick={() =>
                  goToRequests({
                    scope: "active",
                    status: "pending",
                    overdue: true,
                    label: "Travel Decisions Not Made on Time",
                  })
                }
              >
                View {overdueOverview.remaining} more overdue request{overdueOverview.remaining === 1 ? "" : "s"}
              </button>
            )}
          </div>
        </section>
      )}
    </main>
  );
}

export default DashboardStats;
