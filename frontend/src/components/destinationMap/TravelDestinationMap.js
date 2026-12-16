import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import API from "../../services/api";
import { COUNTRIES, MAP_HEIGHT, MAP_WIDTH, ORIGIN } from "./worldMapData";
import { resolveDestination } from "./destinationResolver";
import "./TravelDestinationMap.css";

// One hue, light to dark, for number of trips.
const TRIP_SHADES = ["#cdeae5", "#93d2c7", "#4fae9f", "#167a6e"];
const LAND = "#e6edf2";
const LIST_LIMIT = 8;

const STATUS_OPTIONS = [
  { key: "approved", label: "Approved travel" },
  { key: "all", label: "All requests" },
];

const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    : null;

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

const shadeFor = (trips, maxTrips) => {
  if (!trips) return LAND;
  const share = maxTrips > 1 ? (trips - 1) / (maxTrips - 1) : 1;
  return TRIP_SHADES[Math.min(TRIP_SHADES.length - 1, Math.floor(share * TRIP_SHADES.length))];
};

// A curved flight line from Addis Ababa, bowed toward the top of the map.
const arcPath = ([x1, y1], [x2, y2]) => {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const distance = Math.hypot(dx, dy) || 1;
  const lift = Math.min(140, distance * 0.32);
  let nx = -dy / distance;
  let ny = dx / distance;
  if (ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  const cx = (x1 + x2) / 2 + nx * lift;
  const cy = (y1 + y2) / 2 + ny * lift;
  return `M${x1},${y1} Q${cx.toFixed(1)},${cy.toFixed(1)} ${x2},${y2}`;
};

const aggregate = (rows) => {
  const byPlace = new Map();
  const unplaced = new Map();
  let domesticTrips = 0;
  let totalTrips = 0;
  const travelers = new Set();

  rows.forEach((row) => {
    const trips = Number(row.trip_count || 0);
    totalTrips += trips;
    travelers.add(row.traveler_key);

    const { places, domestic } = resolveDestination(row.destination);

    if (places.length === 0) {
      if (domestic) {
        domesticTrips += trips;
      } else {
        const label = String(row.destination || "").trim();
        unplaced.set(label, (unplaced.get(label) || 0) + trips);
      }
      return;
    }

    places.forEach((place) => {
      const entry =
        byPlace.get(place.id) ||
        {
          place,
          trips: 0,
          approved: 0,
          pending: 0,
          rejected: 0,
          abroadNow: 0,
          latest: null,
          travelers: new Set(),
          spellings: new Set(),
        };

      entry.trips += trips;
      entry.approved += Number(row.approved_count || 0);
      entry.pending += Number(row.pending_count || 0);
      entry.rejected += Number(row.rejected_count || 0);
      entry.abroadNow += Number(row.abroad_now_count || 0);
      entry.travelers.add(row.traveler_key);
      entry.spellings.add(String(row.destination || "").trim());
      if (row.latest_start_date && (!entry.latest || row.latest_start_date > entry.latest)) {
        entry.latest = row.latest_start_date;
      }
      byPlace.set(place.id, entry);
    });
  });

  const destinations = [...byPlace.values()]
    .map((entry) => ({ ...entry, travelerCount: entry.travelers.size }))
    .sort((a, b) => b.trips - a.trips || a.place.name.localeCompare(b.place.name));

  return {
    destinations,
    totalTrips,
    travelerCount: travelers.size,
    domesticTrips,
    unplaced: [...unplaced.entries()].sort((a, b) => b[1] - a[1]),
  };
};

function TravelDestinationMap({ refreshKey }) {
  const [status, setStatus] = useState("approved");
  const [rows, setRows] = useState([]);
  const [scope, setScope] = useState("ministry");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeId, setActiveId] = useState(null);
  const [pointer, setPointer] = useState(null);
  const frameRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");

    API.get(`/dashboard/travel-destinations?status=${status}`)
      .then((response) => {
        if (cancelled) return;
        setRows(response.data?.destinations || []);
        setScope(response.data?.scope || "ministry");
      })
      .catch((requestError) => {
        if (cancelled) return;
        setRows([]);
        setError(requestError?.response?.data?.error || "Unable to load travel destinations.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [status, refreshKey]);

  const summary = useMemo(() => aggregate(rows), [rows]);
  const maxTrips = summary.destinations[0]?.trips || 0;
  const tripsById = useMemo(
    () => new Map(summary.destinations.map((entry) => [entry.place.id, entry])),
    [summary.destinations]
  );
  const active = activeId ? tripsById.get(activeId) : null;

  const showFor = useCallback((id, event) => {
    setActiveId(id);
    if (!event || !frameRef.current) {
      setPointer(null);
      return;
    }
    const bounds = frameRef.current.getBoundingClientRect();
    setPointer({
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
      width: bounds.width,
      height: bounds.height,
    });
  }, []);

  const clear = useCallback(() => {
    setActiveId(null);
    setPointer(null);
  }, []);

  const strokeFor = (trips) => 1.2 + 3.2 * Math.sqrt(trips / (maxTrips || 1));
  const radiusFor = (trips) => 3.5 + 6 * Math.sqrt(trips / (maxTrips || 1));

  const subtitle =
    scope === "own"
      ? "Your trips from Addis Ababa, by destination country."
      : "Trips from Addis Ababa, by destination country.";

  const unplacedTrips = summary.unplaced.reduce((sum, [, trips]) => sum + trips, 0);
  const tooltipEntry = active;
  // Beside the pointer, flipped above it in the lower half so it stays inside the map.
  const tooltipStyle = pointer
    ? {
        left: Math.min(Math.max(pointer.x + 14, 8), pointer.width - 236),
        ...(pointer.y > pointer.height / 2
          ? { bottom: Math.max(pointer.height - pointer.y + 12, 8) }
          : { top: Math.max(pointer.y - 12, 8) }),
      }
    : { right: 12, top: 12 };

  return (
    <article className="dashboard-v2-panel destination-map-panel">
      <div className="dashboard-v2-panel-heading">
        <div>
          <h2>Where Our Travelers Go</h2>
          <p>{subtitle}</p>
        </div>
        <div className="destination-map-toggle" role="group" aria-label="Requests shown on the map">
          {STATUS_OPTIONS.map((option) => (
            <button
              type="button"
              key={option.key}
              className={status === option.key ? "active" : ""}
              aria-pressed={status === option.key}
              onClick={() => setStatus(option.key)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="notice-error destination-map-error">{error}</div>}

      <div className="destination-map-body">
        <div className="destination-map-frame" ref={frameRef} onMouseLeave={clear}>
          <svg
            viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
            role="img"
            aria-label={
              loading
                ? "Loading travel destination map"
                : `Map of ${summary.destinations.length} destination countries reached from Addis Ababa`
            }
          >
            <g className="destination-map-land">
              {COUNTRIES.map((country) => {
                const entry = tripsById.get(country.id);
                return (
                  <path
                    key={country.id}
                    d={country.d}
                    fill={country.a2 === "ET" ? "#f6d7a7" : shadeFor(entry?.trips, maxTrips)}
                    className={entry ? `is-destination${activeId === country.id ? " is-active" : ""}` : ""}
                    onMouseMove={entry ? (event) => showFor(country.id, event) : undefined}
                    onFocus={entry ? () => showFor(country.id) : undefined}
                    onMouseLeave={entry ? clear : undefined}
                    tabIndex={entry ? 0 : undefined}
                  >
                    {entry && <title>{`${country.name}: ${plural(entry.trips, "trip")}`}</title>}
                  </path>
                );
              })}
            </g>

            {!loading && (
              <g className={`destination-map-arcs${activeId ? " has-active" : ""}`}>
                {[...summary.destinations].reverse().map((entry) => {
                  const d = arcPath(ORIGIN.c, entry.place.c);
                  const isActive = activeId === entry.place.id;
                  return (
                    <g key={entry.place.id} className={isActive ? "is-active" : ""}>
                      <path d={d} className="destination-map-arc" strokeWidth={strokeFor(entry.trips)} />
                      <path
                        d={d}
                        className="destination-map-arc-hit"
                        onMouseMove={(event) => showFor(entry.place.id, event)}
                        onMouseLeave={clear}
                      />
                      <circle
                        cx={entry.place.c[0]}
                        cy={entry.place.c[1]}
                        r={radiusFor(entry.trips)}
                        className="destination-map-dot"
                        onMouseMove={(event) => showFor(entry.place.id, event)}
                        onMouseLeave={clear}
                      />
                    </g>
                  );
                })}
              </g>
            )}

            <g className="destination-map-origin" aria-hidden="true">
              <circle cx={ORIGIN.c[0]} cy={ORIGIN.c[1]} r="9" className="pulse" />
              <circle cx={ORIGIN.c[0]} cy={ORIGIN.c[1]} r="5.5" />
              <text x={ORIGIN.c[0] + 10} y={ORIGIN.c[1] + 16}>Addis Ababa</text>
            </g>
          </svg>

          {loading && <div className="destination-map-overlay">Loading destinations...</div>}
          {!loading && !error && summary.destinations.length === 0 && (
            <div className="destination-map-overlay">
              {status === "approved"
                ? "No approved foreign travel has a destination yet."
                : "No travel request has a destination yet."}
            </div>
          )}

          {tooltipEntry && (
            <div className="destination-map-tooltip" style={tooltipStyle} role="status">
              <strong>{tooltipEntry.place.name}</strong>
              <dl>
                <div>
                  <dt>Trips</dt>
                  <dd>{tooltipEntry.trips}</dd>
                </div>
                <div>
                  <dt>Travelers</dt>
                  <dd>{tooltipEntry.travelerCount}</dd>
                </div>
                {status === "all" && (
                  <>
                    <div>
                      <dt>Approved</dt>
                      <dd>{tooltipEntry.approved}</dd>
                    </div>
                    <div>
                      <dt>Pending</dt>
                      <dd>{tooltipEntry.pending}</dd>
                    </div>
                    <div>
                      <dt>Not approved</dt>
                      <dd>{tooltipEntry.rejected}</dd>
                    </div>
                  </>
                )}
                {tooltipEntry.abroadNow > 0 && (
                  <div>
                    <dt>There today</dt>
                    <dd>{tooltipEntry.abroadNow}</dd>
                  </div>
                )}
              </dl>
              {tooltipEntry.latest && <small>Latest trip starts {formatDate(tooltipEntry.latest)}</small>}
              {tooltipEntry.spellings.size > 1 && (
                <small>Entered as: {[...tooltipEntry.spellings].join(", ")}</small>
              )}
            </div>
          )}
        </div>

        <aside className="destination-map-side">
          <div className="destination-map-totals">
            <span>
              <strong>{loading ? "-" : summary.destinations.length}</strong>
              Countries
            </span>
            <span>
              <strong>{loading ? "-" : summary.totalTrips}</strong>
              Trips
            </span>
            <span>
              <strong>{loading ? "-" : summary.travelerCount}</strong>
              Travelers
            </span>
          </div>

          <ol className="destination-map-list" aria-label="Top destination countries">
            {summary.destinations.slice(0, LIST_LIMIT).map((entry) => (
              <li key={entry.place.id}>
                <button
                  type="button"
                  className={activeId === entry.place.id ? "active" : ""}
                  onMouseEnter={() => showFor(entry.place.id)}
                  onFocus={() => showFor(entry.place.id)}
                  onMouseLeave={clear}
                  onBlur={clear}
                >
                  <span className="destination-map-name">{entry.place.name}</span>
                  <span className="destination-map-count">
                    {entry.trips}
                    <small>{plural(entry.travelerCount, "traveler")}</small>
                  </span>
                  <i aria-hidden="true">
                    <b style={{ width: `${Math.max(4, (entry.trips / (maxTrips || 1)) * 100)}%` }} />
                  </i>
                </button>
              </li>
            ))}
          </ol>

          {summary.destinations.length > LIST_LIMIT && (
            <p className="destination-map-note">
              and {summary.destinations.length - LIST_LIMIT} more{" "}
              {summary.destinations.length - LIST_LIMIT === 1 ? "country" : "countries"} on the map.
            </p>
          )}

          {!loading && (summary.unplaced.length > 0 || summary.domesticTrips > 0) && (
            <p className="destination-map-note">
              {summary.unplaced.length > 0 && (
                <>
                  Not placed on the map ({plural(unplacedTrips, "trip")}):{" "}
                  {summary.unplaced
                    .slice(0, 4)
                    .map(([label, trips]) => `"${label}" (${trips})`)
                    .join(", ")}
                  {summary.unplaced.length > 4 ? ", ..." : ""}.{" "}
                </>
              )}
              {summary.domesticTrips > 0 && <>{plural(summary.domesticTrips, "trip")} entered as Ethiopia.</>}
            </p>
          )}
        </aside>
      </div>
    </article>
  );
}

export default TravelDestinationMap;
