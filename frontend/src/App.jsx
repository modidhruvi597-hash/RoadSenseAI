import { useEffect, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import "./App.css";

const API = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL?.trim() || "";
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() || "";
const SUPABASE_AUTH_ENABLED = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
const SUPABASE_AUTH_CONFIG_INVALID =
  Boolean(SUPABASE_URL) !== Boolean(SUPABASE_ANON_KEY);
const SUPABASE_AUTH_REQUIRED =
  SUPABASE_AUTH_ENABLED || SUPABASE_AUTH_CONFIG_INVALID;
const supabase = SUPABASE_AUTH_ENABLED
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;
const MAX_IMAGE_PIXELS = 25_000_000;

function authHeaders(session) {
  return session?.access_token
    ? { Authorization: `Bearer ${session.access_token}` }
    : {};
}

async function validateImageContent(file) {
  let header;
  try {
    header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  } catch {
    return "The selected image could not be read. Please choose another file.";
  }

  const signatures = {
    "image/jpeg":
      header.length >= 3 &&
      header[0] === 0xff &&
      header[1] === 0xd8 &&
      header[2] === 0xff,
    "image/png":
      header.length >= 8 &&
      header[0] === 0x89 &&
      header[1] === 0x50 &&
      header[2] === 0x4e &&
      header[3] === 0x47 &&
      header[4] === 0x0d &&
      header[5] === 0x0a &&
      header[6] === 0x1a &&
      header[7] === 0x0a,
    "image/webp":
      header.length >= 12 &&
      header[0] === 0x52 &&
      header[1] === 0x49 &&
      header[2] === 0x46 &&
      header[3] === 0x46 &&
      header[8] === 0x57 &&
      header[9] === 0x45 &&
      header[10] === 0x42 &&
      header[11] === 0x50
  };

  if (!signatures[file.type]) {
    return "The image content does not match a valid JPG, PNG, or WEBP file.";
  }

  try {
    const image = await createImageBitmap(file);
    try {
      if (image.width * image.height > MAX_IMAGE_PIXELS) {
        return "The selected image exceeds the 25 million pixel limit. Please choose a smaller image.";
      }
    } finally {
      image.close();
    }
  } catch {
    return "The selected image is damaged or cannot be decoded. Please choose another file.";
  }

  return "";
}

async function fetchDashboardAndComplaints(session) {
  const headers = authHeaders(session);
  const [s, c] = await Promise.all([
    fetch(`${API}/dashboard`, { headers }),
    fetch(`${API}/complaints`, { headers })
  ]);
  if (!s.ok || !c.ok) throw new Error("API request failed");
  return Promise.all([s.json(), c.json()]);
}

function ComplaintImage({ path, session, alt, style, onClick }) {
  const src = `${API}${path}`;
  if (!SUPABASE_AUTH_REQUIRED) {
    return (
      <a
        href={src}
        target="_blank"
        rel="noreferrer"
        className="complaint-image-link"
        onClick={onClick}
      >
        <img src={src} alt={alt} style={style} />
      </a>
    );
  }
  return (
    <AuthenticatedComplaintImage
      path={path}
      session={session}
      alt={alt}
      style={style}
      onClick={onClick}
    />
  );
}

function AuthenticatedComplaintImage({ path, session, alt, style, onClick }) {
  const accessToken = session?.access_token || "";
  const requestKey = `${path}:${accessToken}`;
  const [result, setResult] = useState({ key: "", src: "", failed: false });

  useEffect(() => {
    let active = true;
    let objectUrl = "";
    const controller = new AbortController();

    async function loadImage() {
      try {
        const response = await fetch(`${API}${path}`, {
          headers: accessToken
            ? { Authorization: `Bearer ${accessToken}` }
            : {},
          signal: controller.signal
        });
        if (!response.ok) throw new Error("Image request failed");
        const nextObjectUrl = URL.createObjectURL(await response.blob());
        if (active) {
          objectUrl = nextObjectUrl;
          setResult({ key: requestKey, src: objectUrl, failed: false });
        } else {
          URL.revokeObjectURL(nextObjectUrl);
        }
      } catch {
        if (active) setResult({ key: requestKey, src: "", failed: true });
      }
    }

    loadImage();
    return () => {
      active = false;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path, accessToken, requestKey]);

  if (result.key !== requestKey) {
    return <span className="image-loading">Loading image...</span>;
  }
  if (result.failed) return <span className="image-error">Image unavailable</span>;

  return (
    <a
      href={result.src}
      target="_blank"
      rel="noreferrer"
      className="complaint-image-link"
      onClick={onClick}
    >
      <img src={result.src} alt={alt} style={style} />
    </a>
  );
}

function DistributionChart({ eyebrow, title, total, items }) {
  return (
    <div className="panel chart-panel">
      <div className="panel-heading">
        <div>
          <span className="eyebrow">{eyebrow}</span>
          <h3>{title}</h3>
        </div>
        <span className="count">{total} TOTAL</span>
      </div>
      <div className="chart-list">
        {items.map(({ label, count, tone }) => {
          const pct = total > 0 ? Math.round((count / total) * 100) : 0;
          const width = total > 0 ? (count / total) * 100 : 0;
          return (
            <div className="chart-row" key={label}>
              <div className="chart-row-head">
                <span className="chart-label">
                  <span className={`chart-dot ${tone}`}></span>
                  {label}
                </span>
                <span className="chart-values">
                  <strong>{count}</strong>
                  <small>{pct}%</small>
                </span>
              </div>
              <div className="chart-track">
                <div
                  className={`chart-fill ${tone}`}
                  style={{ width: `${width}%` }}
                ></div>
              </div>
            </div>
          );
        })}
      </div>
      {total === 0 && (
        <p className="chart-empty">No complaints recorded yet.</p>
      )}
    </div>
  );
}

function App() {
  const [stats, setStats] = useState({});
  const [complaints, setComplaints] = useState([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [severityFilter, setSeverityFilter] = useState("All");
  const [form, setForm] = useState({
    name: "", location: "", description: "", damage_type: "Pothole"
  });
  const [file, setFile] = useState(null);
  const [selectedComplaint, setSelectedComplaint] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const detailRequestId = useRef(0);
  const [connectionStatus, setConnectionStatus] = useState("checking");
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(!SUPABASE_AUTH_ENABLED);
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const canManageComplaints =
    !SUPABASE_AUTH_REQUIRED ||
    Boolean(session?.user?.app_metadata?.role === "maintainer");

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) setAuthMessage("Could not restore the sign-in session.");
      setSession(data.session);
      setAuthReady(true);
    }).catch(() => {
      if (!active) return;
      setAuthMessage("Could not restore the sign-in session.");
      setAuthReady(true);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        setSession(nextSession);
        setAuthReady(true);
        if (nextSession?.user?.app_metadata?.role !== "maintainer") {
          setStats({});
          setComplaints([]);
          setSelectedComplaint(null);
        }
      }
    );
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  async function signIn(e) {
    e.preventDefault();
    if (!supabase) return;
    setAuthLoading(true);
    setAuthMessage("");
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: authEmail,
        password: authPassword
      });
      if (error) {
        setAuthMessage("Sign-in failed. Check the credentials and maintainer role.");
      } else {
        setAuthPassword("");
      }
    } catch {
      setAuthMessage("Sign-in failed. Check the credentials and network connection.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function signOut() {
    if (!supabase) return;
    try {
      const { error } = await supabase.auth.signOut();
      if (error) setAuthMessage("Sign-out failed. Please try again.");
      else setAuthMessage("");
    } catch {
      setAuthMessage("Sign-out failed. Please try again.");
    }
  }

  async function refresh() {
    if (!canManageComplaints) return;
    try {
      const [statsData, complaintsData] = await fetchDashboardAndComplaints(session);
      setStats(statsData);
      setComplaints(complaintsData);
    } catch {
      setMessage("Cannot load complaint data. Check backend access and connectivity.");
    }
  }

  useEffect(() => {
    if (!authReady || !canManageComplaints) return;
    let active = true;
    async function load() {
      try {
        const [statsData, complaintsData] =
          await fetchDashboardAndComplaints(session);
        if (active) {
          setStats(statsData);
          setComplaints(complaintsData);
        }
      } catch {
        if (active) {
          setMessage("Cannot load complaint data. Check backend access and connectivity.");
        }
      }
    }
    load();
    const timer = setInterval(load, 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [authReady, canManageComplaints, session]);

  useEffect(() => {
    if (!selectedComplaint) return;
    function onKeyDown(e) {
      if (e.key === "Escape") {
        closeComplaintDetails();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedComplaint]);

  useEffect(() => {
    let active = true;
    async function checkHealth() {
      try {
        const res = await fetch(`${API}/health`, {
          signal: AbortSignal.timeout(5000)
        });
        if (active) setConnectionStatus(res.ok ? "connected" : "disconnected");
      } catch {
        if (active) setConnectionStatus("disconnected");
      }
    }
    checkHealth();
    const timer = setInterval(checkHealth, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  function closeComplaintDetails() {
    detailRequestId.current += 1;
    setSelectedComplaint(null);
    setDetailLoading(false);
    setDetailError("");
  }

  async function openComplaintDetails(complaint) {
    const requestId = ++detailRequestId.current;
    setSelectedComplaint(complaint);
    setDetailLoading(true);
    setDetailError("");

    try {
      const response = await fetch(
        `${API}/complaints/${encodeURIComponent(complaint.id)}`,
        { headers: authHeaders(session) }
      );
      if (!response.ok) throw new Error("Failed to load latest complaint details");
      const fresh = await response.json();
      if (detailRequestId.current === requestId) {
        setSelectedComplaint(fresh);
      }
    } catch {
      if (detailRequestId.current === requestId) {
        setDetailError("Showing cached record. Could not refresh details from server.");
      }
    } finally {
      if (detailRequestId.current === requestId) {
        setDetailLoading(false);
      }
    }
  }

  function formatSubmissionDate(value) {
    if (!value) return "N/A";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
  }

  async function submit(e) {
    e.preventDefault();
    if (file && !canManageComplaints) {
      setMessage("Sign in as a maintainer before attaching an image.");
      return;
    }
    setLoading(true);
    setMessage("");

    try {
      let validationError =
        !form.name.trim()
          ? "Please enter your name."
          : form.name.length > 100
          ? "Name must be 100 characters or fewer."
          : !form.location.trim()
          ? "Please enter a road location."
          : form.location.length > 250
          ? "Location must be 250 characters or fewer."
          : !form.description.trim()
          ? "Please describe the road damage."
          : form.description.length > 1000
          ? "Description must be 1000 characters or fewer."
          : file && !["image/jpeg", "image/png", "image/webp"].includes(file.type)
          ? "Please choose a JPG, PNG, or WEBP image."
          : file && file.size > 5 * 1024 * 1024
          ? "The image must be 5 MB or smaller."
          : "";

      if (!validationError && file) {
        validationError = await validateImageContent(file);
      }
      if (validationError) {
        setMessage(validationError);
        return;
      }

      const response = await fetch(`${API}/complaints`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form)
      });

      const result = await response.json();
      if (!response.ok) throw new Error(result.detail || "Registration failed");

      if (file) {
        const data = new FormData();
        data.append("file", file);
        const upload = await fetch(
          `${API}/complaints/${result.complaint_id}/image`,
          {
            method: "POST",
            headers: authHeaders(session),
            body: data
          }
        );
        if (!upload.ok) {
          const err = await upload.json();
          throw new Error("Complaint created, but image upload failed: " + err.detail);
        }
      }

      setMessage(
        file
          ? `Complaint and image uploaded successfully! ID: ${result.complaint_id}`
          : `Complaint registered successfully! ID: ${result.complaint_id}`
      );
      setForm({ name: "", location: "", description: "", damage_type: "Pothole" });
      setFile(null);
      e.target.reset();
      await refresh();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function updateStatus(id, status) {
    try {
      const response = await fetch(
        `${API}/complaints/${id}/status?status=${encodeURIComponent(status)}`,
        { method: "PATCH", headers: authHeaders(session) }
      );
      if (!response.ok) throw new Error("Status update failed");
      setMessage(`Complaint ${id} updated to ${status}`);
      await refresh();
    } catch (err) {
      setMessage(err.message);
    }
  }

  const hasActiveFilters =
    search.trim() !== "" || statusFilter !== "All" || severityFilter !== "All";

  function clearFilters() {
    setSearch("");
    setStatusFilter("All");
    setSeverityFilter("All");
  }

  const filtered = complaints.filter(c => {
    const matchesSearch = [c.id, c.name, c.location, c.damage_type, c.status]
      .join(" ").toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === "All" || c.status === statusFilter;
    const matchesSeverity = severityFilter === "All" || c.severity === severityFilter;
    return matchesSearch && matchesStatus && matchesSeverity;
  });

  const totalComplaints = stats.total ?? 0;

  const cards = [
    ["Total Complaints", totalComplaints, "◫", "blue"],
    ["Pending Complaints", stats.pending ?? 0, "◷", "orange"],
    ["In Progress Complaints", stats.in_progress ?? 0, "↗", "purple"],
    ["Resolved Complaints", stats.resolved ?? 0, "✓", "green"],
    ["High Severity", stats.high_severity ?? 0, "!", "red"]
  ];

  const statusDistribution = [
    { label: "Pending", count: stats.pending ?? 0, tone: "pending" },
    { label: "In Progress", count: stats.in_progress ?? 0, tone: "in-progress" },
    { label: "Resolved", count: stats.resolved ?? 0, tone: "resolved" },
    { label: "Rejected", count: stats.rejected ?? 0, tone: "rejected" }
  ];

  const severityDistribution = [
    { label: "High", count: stats.high_severity ?? 0, tone: "high" },
    { label: "Medium", count: stats.medium_severity ?? 0, tone: "medium" },
    { label: "Low", count: stats.low_severity ?? 0, tone: "low" }
  ];

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand"><span className="brand-icon">R</span><div>RoadSense <small>AI ROAD INTELLIGENCE</small></div></div>
        <div className="nav-label">WORKSPACE</div>
        {canManageComplaints && <a className="nav active" href="#dashboard">▦ &nbsp; Dashboard</a>}
        <a className="nav" href="#report">＋ &nbsp; Report Damage</a>
        {canManageComplaints && <a className="nav" href="#complaints">▤ &nbsp; Complaints</a>}
        <div className="sidebar-bottom">
          <span className={`live-dot ${connectionStatus}`}></span>
          {connectionStatus === "connected"
            ? "Connected"
            : connectionStatus === "checking"
            ? "Checking..."
            : "Disconnected"}
          <small>RoadSense AI Prototype · v2.0</small>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div><span className="eyebrow">ROAD INTELLIGENCE / OVERVIEW</span><h1>Dashboard</h1></div>
          {canManageComplaints && (
            <button className="refresh" onClick={refresh}>↻ &nbsp; Refresh data</button>
          )}
        </header>

        <section className="welcome">
          <div><span className="eyebrow light">SMARTER ROADS. SAFER JOURNEYS.</span>
            <h2>Welcome to RoadSense AI</h2>
            <p>Monitor road damage reports and manage maintenance complaints in one place.</p>
          </div>
          <div className="welcome-mark">RS<span>AI</span></div>
        </section>

        {SUPABASE_AUTH_REQUIRED && (
          <section className="panel auth-panel" aria-label="Maintainer access">
            <div>
              <span className="eyebrow">MAINTAINER ACCESS</span>
              <h3>Complaint management</h3>
            </div>
            {SUPABASE_AUTH_CONFIG_INVALID && (
              <p className="auth-feedback" role="alert">
                Configure both VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.
              </p>
            )}
            {SUPABASE_AUTH_ENABLED && !authReady && (
              <p className="auth-feedback">Restoring sign-in session...</p>
            )}
            {SUPABASE_AUTH_ENABLED && authReady && !session && (
              <form className="auth-form" onSubmit={signIn}>
                <label>
                  Email
                  <input
                    type="email"
                    autoComplete="username"
                    required
                    value={authEmail}
                    onChange={e => setAuthEmail(e.target.value)}
                  />
                </label>
                <label>
                  Password
                  <input
                    type="password"
                    autoComplete="current-password"
                    required
                    value={authPassword}
                    onChange={e => setAuthPassword(e.target.value)}
                  />
                </label>
                <button className="primary" disabled={authLoading}>
                  {authLoading ? "Signing in..." : "Sign in"}
                </button>
              </form>
            )}
            {session && (
              <div className="auth-session">
                <span>
                  {session.user?.email || "Signed-in user"}
                  {canManageComplaints
                    ? " · Maintainer"
                    : " · Maintainer role required"}
                </span>
                <button className="refresh" onClick={signOut}>Sign out</button>
              </div>
            )}
            {authMessage && <p className="auth-feedback" role="alert">{authMessage}</p>}
          </section>
        )}

        {message && <div className="notice">{message}<button onClick={() => setMessage("")}>×</button></div>}

        {canManageComplaints && (
          <section id="dashboard" className="stats">
            {cards.map(([label, value, icon, color]) => (
              <div className="stat" key={label}>
                <div className={`stat-icon ${color}`}>{icon}</div>
                <span>{label}</span><strong>{value}</strong>
              </div>
            ))}
          </section>
        )}

        {canManageComplaints && (
          <section className="analytics-grid" aria-label="Dashboard analytics">
            <DistributionChart
              eyebrow="WORKFLOW ANALYTICS"
              title="Complaint Status Distribution"
              total={totalComplaints}
              items={statusDistribution}
            />
            <DistributionChart
              eyebrow="RISK BREAKDOWN"
              title="Severity Distribution"
              total={totalComplaints}
              items={severityDistribution}
            />
          </section>
        )}

        <section className="content-grid">
          <div className="panel report-panel" id="report">
            <div className="panel-heading"><div><span className="eyebrow">CITIZEN PORTAL</span><h3>Report Road Damage</h3></div><span className="step">NEW REPORT</span></div>
            <form onSubmit={submit}>
              <label>Full Name<input required minLength="2" maxLength="100" placeholder="Enter your name" value={form.name} onChange={e => setForm({...form, name:e.target.value})}/></label>
              <label>Road Location<input required minLength="3" maxLength="250" placeholder="Street, area or landmark" value={form.location} onChange={e => setForm({...form, location:e.target.value})}/></label>
              <label>Damage Type<select value={form.damage_type} onChange={e => setForm({...form, damage_type:e.target.value})}>
                <option>Pothole</option><option>Crack</option><option>Road Breakage</option><option>Water Logging</option><option>Other</option>
              </select></label>
              <label>Description<textarea required minLength="5" maxLength="1000" placeholder="Describe the road condition..." value={form.description} onChange={e => setForm({...form, description:e.target.value})}/></label>
              {!SUPABASE_AUTH_REQUIRED || canManageComplaints ? (
                <label className="upload-label">Upload Road Image <span className="optional">OPTIONAL · MAX 5 MB</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => setFile(e.target.files[0] || null)}/>
                </label>
              ) : (
                <p className="auth-feedback upload-label">
                  Sign in as a maintainer to attach an image.
                </p>
              )}
              <button className="primary" disabled={loading}>{loading ? "Submitting..." : "Submit Complaint →"}</button>
            </form>
          </div>

          <div className="panel info-panel">
            <span className="eyebrow">SYSTEM INSIGHTS</span><h3>How it works</h3>
            <div className="insight"><span>01</span><div><b>Report damage</b><p>Submit the road location and damage details.</p></div></div>
            <div className="insight"><span>02</span><div><b>Severity assessment</b><p>Rule-based scoring assigns a priority level.</p></div></div>
            <div className="insight"><span>03</span><div><b>Track resolution</b><p>Monitor complaint status through the dashboard.</p></div></div>
            <div className="system-status">
              <span className={`live-dot ${connectionStatus}`}></span>
              <div>
                <b>Backend services</b>
                <small>
                  {connectionStatus === "connected"
                    ? "Connected to FastAPI"
                    : connectionStatus === "checking"
                    ? "Checking connection..."
                    : "Unreachable — check server"}
                </small>
              </div>
              <span className={
                connectionStatus === "connected" ? "online" :
                connectionStatus === "checking" ? "conn-checking" : "conn-offline"
              }>
                {connectionStatus === "connected" ? "ONLINE" :
                 connectionStatus === "checking" ? "CHECKING" : "OFFLINE"}
              </span>
            </div>
            <p className="disclaimer">Prototype note: Severity is calculated using predefined rules. This build does not currently run the original trained pothole detection model.</p>
          </div>
        </section>

        {canManageComplaints && (
        <section className="panel table-panel" id="complaints">
          <div className="panel-heading">
            <div><span className="eyebrow">RECORD MANAGEMENT</span><h3>Recent Complaints</h3></div>
            <span className="count">
              {filtered.length === complaints.length
                ? `${complaints.length} RECORDS`
                : `${filtered.length} OF ${complaints.length} RECORDS`}
            </span>
          </div>
          <div className="filter-bar">
            <label className="filter-field search-field">
              <span>Search</span>
              <input
                className="search"
                placeholder="Search ID, name or location..."
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </label>
            <label className="filter-field">
              <span>Status</span>
              <select
                className="filter-select"
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
              >
                <option value="All">All</option>
                <option value="Pending">Pending</option>
                <option value="In Progress">In Progress</option>
                <option value="Resolved">Resolved</option>
                <option value="Rejected">Rejected</option>
              </select>
            </label>
            <label className="filter-field">
              <span>Severity</span>
              <select
                className="filter-select"
                value={severityFilter}
                onChange={e => setSeverityFilter(e.target.value)}
              >
                <option value="All">All</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </label>
            <button
              type="button"
              className="clear-filters"
              onClick={clearFilters}
              disabled={!hasActiveFilters}
            >
              Clear Filters
            </button>
          </div>
	  <div className="table-wrap">
  <table>
    <thead>
      <tr>
        <th>COMPLAINT ID</th>
        <th>LOCATION</th>
        <th>IMAGE</th>
        <th>TYPE</th>
        <th>SEVERITY</th>
        <th>STATUS</th>
        <th>UPDATE STATUS</th>
      </tr>
    </thead>
            <tbody>{filtered.map(c => <tr
              key={c.id}
              className="complaint-row"
              onClick={() => openComplaintDetails(c)}
            >
              <td className="id-cell">
                <button
                  type="button"
                  className="id-button"
                  onClick={e => {
                    e.stopPropagation();
                    openComplaintDetails(c);
                  }}
                >
                  {c.id}
                </button>
              </td>
<td>{c.location}<small>{c.name}</small></td>
<td>
  {c.image ? (
      <ComplaintImage
        path={c.image}
        session={session}
        alt={`Road damage ${c.id}`}
        style={{ width: "75px", height: "55px", objectFit: "cover", borderRadius: "7px" }}
        onClick={e => e.stopPropagation()}
      />
  ) : (
    <span style={{ color: "#94a3b8", fontSize: "12px" }}>No image</span>
  )}
</td>
<td>{c.damage_type}</td>
              <td><span className={`severity ${c.severity.toLowerCase()}`}>{c.severity}</span></td>
              <td><span className={`status ${c.status.toLowerCase().replace(" ","-")}`}>{c.status}</span></td>
              <td onClick={e => e.stopPropagation()}>
                <select
                  className="status-select"
                  value={c.status}
                  onChange={e => updateStatus(c.id, e.target.value)}
                >
                  <option>Pending</option><option>In Progress</option><option>Resolved</option><option>Rejected</option>
                </select>
              </td>
            </tr>)}
            {filtered.length === 0 && (
              <tr>
                <td colSpan="7" className="empty">
                  {complaints.length === 0
                    ? "No complaints found. Submit a report to get started."
                    : "No complaints match the selected filters."}
                </td>
              </tr>
            )}</tbody>
          </table></div>
        </section>
        )}
        {selectedComplaint && (
          <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="complaint-modal-title"
            onClick={closeComplaintDetails}
          >
            <div className="modal-card" onClick={e => e.stopPropagation()}>
              <div className="modal-header">
                <div>
                  <span className="eyebrow">COMPLAINT DETAILS</span>
                  <h3 id="complaint-modal-title">{selectedComplaint.id}</h3>
                </div>
                <button
                  type="button"
                  className="modal-close"
                  aria-label="Close complaint details"
                  onClick={closeComplaintDetails}
                >
                  ×
                </button>
              </div>

              {detailLoading && <div className="modal-note">Refreshing latest details...</div>}
              {detailError && <div className="modal-note warn">{detailError}</div>}

              <div className="modal-body">
                <div className="detail-grid">
                  <div className="detail-item">
                    <span>Citizen Name</span>
                    <strong>{selectedComplaint.name}</strong>
                  </div>
                  <div className="detail-item">
                    <span>Submission Date</span>
                    <strong>{formatSubmissionDate(selectedComplaint.created_at)}</strong>
                  </div>
                  <div className="detail-item full">
                    <span>Location</span>
                    <strong>{selectedComplaint.location}</strong>
                  </div>
                  <div className="detail-item">
                    <span>Damage Type</span>
                    <strong>{selectedComplaint.damage_type}</strong>
                  </div>
                  <div className="detail-item">
                    <span>Severity Score</span>
                    <strong>{selectedComplaint.score ?? "N/A"} / 100</strong>
                  </div>
                  <div className="detail-item">
                    <span>Severity</span>
                    <div>
                      <span className={`severity ${(selectedComplaint.severity || "low").toLowerCase()}`}>
                        {selectedComplaint.severity}
                      </span>
                    </div>
                  </div>
                  <div className="detail-item">
                    <span>Complaint Status</span>
                    <div>
                      <span className={`status ${(selectedComplaint.status || "pending").toLowerCase().replace(" ", "-")}`}>
                        {selectedComplaint.status}
                      </span>
                    </div>
                  </div>
                  <div className="detail-item full">
                    <span>Description</span>
                    <p>{selectedComplaint.description}</p>
                  </div>
                </div>

                <div className="modal-image-section">
                  <div className="modal-image-header">
                    <span>Uploaded Road Damage Image</span>
                    {selectedComplaint.image && <span>Open image for full size ↗</span>}
                  </div>
                  {selectedComplaint.image ? (
                    <div className="modal-image-frame">
                      <ComplaintImage
                        path={selectedComplaint.image}
                        session={session}
                        alt={`Road damage ${selectedComplaint.id}`}
                      />
                    </div>
                  ) : (
                    <div className="modal-no-image">No image uploaded</div>
                  )}
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="modal-close-btn" onClick={closeComplaintDetails}>
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
        <footer>ROADSENSE AI <span>·</span> INTELLIGENT ROAD DAMAGE & COMPLAINT MANAGEMENT <span>·</span> B.TECH PROJECT PROTOTYPE</footer>
      </main>
    </div>
  );
}

export default App;
