import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  available,
  limits,
  type Usage,
  type Gate,
  type Workload,
} from "../../../../packages/contracts/src/resources";
import "./resources.css";

const pages = [
  "Resources",
  "Storage Usage",
  "AI & Processing",
  "Public Access Controls",
  "Workloads",
  "Zero-cost protection",
] as const;
type Page = (typeof pages)[number];
const [home, storage, ai, controls, workloads, policy] = pages;
const base = "/api/v1/owner/";
const date = (n: number) =>
  new Date(n).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
const size = (n: number) =>
  n < 1000
    ? n + " B"
    : n < 1000000
      ? (n / 1000).toFixed(1) + " KB"
      : Number((n / 1000000).toFixed(2)) + " MB";
const usage = (g: Gate) => g.held_neurons + g.settled_neurons;
const reason = (g: Gate | null) => {
  if (!g) return "The public capacity service is unavailable.";
  if (g.reason === "UNVERIFIED" || g.reason === "NO_LEDGER")
    return "Free capacity and model availability have not been verified.";
  if (g.reason === "BUDGET")
    return g.admitted_dynamic_requests >= 500
      ? "Public request capacity is exhausted for this UTC day."
      : "Public AI has reached its protection threshold.";
  if (g.reason === "STALE" || !g.valid_until || g.valid_until <= Date.now())
    return "Capacity information needs to be refreshed by the provider.";
  if (g.reason === "HEADROOM")
    return "Remaining capacity is reserved for owner operations and safety margins.";

  if (g.manual_pause) return "Public AI was paused by the owner.";
  return available(g)
    ? "Current capacity checks passed."
    : "Request a resume to recheck availability.";
};
const state = (g: Gate | null) =>
  available(g)
    ? "Active"
    : g?.manual_pause
      ? "Manually paused"
      : !g
        ? "Unavailable"
        : "Paused";
const tone = (n: number) =>
  n >= 1 ? "Exhausted" : n >= 0.85 ? "Near limit" : "Within limit";
const types = [
  "Local AI inference",
  "Embedding generation",
  "OCR processing",
  "Document generation",
];
function Badge({ children }: { children: string }) {
  const style = ["Within limit", "Active", "Completed"].includes(children)
    ? "good"
    : ["Near limit", "Paused", "Manually paused", "Interrupted"].includes(
          children,
        )
      ? "warn"
      : ["Exhausted", "Blocked", "Failed"].includes(children)
        ? "bad"
        : "";
  return <span className={"r-badge " + style}>{children}</span>;
}
function Meter({ value, max }: { value: number; max: number }) {
  return (
    <progress
      aria-label="Capacity used"
      className={value >= max ? "bad" : value >= 0.85 * max ? "warn" : ""}
      max={max}
      value={value}
    />
  );
}
function Line({
  title,
  value,
  badge,
  children,
}: {
  title: string;
  value?: ReactNode;
  badge?: string;
  children?: ReactNode;
}) {
  return (
    <div className="r-line">
      <div>
        <strong>{title}</strong>
        {children}
      </div>
      <div>
        {value}
        {badge && <Badge>{badge}</Badge>}
      </div>
    </div>
  );
}
function Card({
  label,
  number,
  status,
  detail,
  percent,
  onClick,
}: {
  label: string;
  number: ReactNode;
  status?: string;
  detail: string;
  percent?: number;
  onClick: () => void;
}) {
  return (
    <button className="r-card" onClick={onClick}>
      <span>
        {label} <span aria-hidden="true">↗</span>
      </span>
      <b>{number}</b>
      {percent !== undefined ? (
        <Meter value={percent} max={1} />
      ) : (
        status && <Badge>{status}</Badge>
      )}
      <small>{detail}</small>
    </button>
  );
}
function Alert({ children }: { children: ReactNode }) {
  return (
    <div className="r-alert" role="status">
      {children}
    </div>
  );
}
function Popup({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="r-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <h2 id="r-title">{title}</h2>
      {children}
    </dialog>
  );
}
function Local() {
  return (
    <article>
      <h2>Browser-local processing</h2>
      <p>
        Confidential workloads stay on the authorized device. No external AI
        fallback.
      </p>
      {types.map((t) => (
        <Line key={t} title={t} badge="Not configured" />
      ))}
    </article>
  );
}

export function Resources({
  csrf,
  refresh,
}: {
  csrf: string;
  refresh: () => void;
}) {
  const [page, setPage] = useState<Page>(home),
    [data, set] = useState<Usage | null>(null);
  const [loading, load] = useState(true),
    [failed, fail] = useState(false);
  const [confirm, ask] = useState<boolean | null>(null),
    [busy, wait] = useState(false),
    [note, say] = useState("");
  const [chosen, choose] = useState<Workload | null>(null);
  const [kind, filter] = useState(""),
    [status, select] = useState(""),
    [days, period] = useState(30);
  const seq = useRef(0);
  function go(next: Page) {
    setPage(next);
    say("");
    window.scrollTo(0, 0);
  }
  async function get(path: string, init?: RequestInit) {
    const r = await fetch(base + path, {
      ...init,
      signal: AbortSignal.timeout(12000),
      cache: "no-store",
      redirect: "error",
    });
    if (r.status === 401) refresh();
    if (!r.ok) throw Error(String(r.status));
    return r.json();
  }
  async function reload() {
    const id = ++seq.current;
    load(true);
    try {
      const next: Usage = await get("resources/usage");
      if (id === seq.current) {
        set(next);
        fail(false);
      }
    } catch {
      if (id === seq.current) fail(true);
    } finally {
      if (id === seq.current) load(false);
    }
  }
  useEffect(() => {
    void reload();
    const timer = setInterval(() => {
      if (!document.hidden) void reload();
    }, 60000);
    return () => {
      clearInterval(timer);
      seq.current++;
    };
  }, []);
  const stale = failed || (!!data && Date.now() - data.at > 120000);
  const g = stale || !data?.gate?.utc_day ? null : data.gate;
  const s = data?.storage;
  const bytes = s ? s.bytes + s.held : 0,
    count = s ? s.count + s.heldCount : 0;
  const fraction = Math.max(bytes / limits.bytes, count / limits.count);
  const jobs = data?.jobs ?? [];
  const shown = jobs.filter(
    (j) =>
      (!kind || j.kind === kind) &&
      (!status || j.state === status) &&
      j.started >= Date.now() - days * 86400000,
  );
  async function change() {
    if (busy || confirm === null || !g) return;
    wait(true);
    say("");
    try {
      const op = await get("resources/public-pause", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf,
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({ revision: g.gate_revision, pause: confirm }),
      });
      const result = await get("operations/" + op.operationId);
      if (result.status !== "COMPLETED" || !!result.pause !== confirm)
        throw Error();
      say(
        confirm
          ? "Public AI has been paused."
          : "The resume request was approved. Check the current status below.",
      );
    } catch (e) {
      say(
        e instanceof Error && e.message === "503" && !confirm
          ? "Unable to resume public AI. Free capacity cannot be guaranteed."
          : "The change could not be confirmed. Review the current state before trying again.",
      );
    } finally {
      ask(null);
      await reload();
      wait(false);
    }
  }
  const link = (to: Page, label: string) => (
    <button className="text" onClick={() => go(to)}>
      {label} →
    </button>
  );
  const jobList = (rows: Workload[]) =>
    !data?.jobs ? (
      <p>Workload status unavailable.</p>
    ) : !rows.length ? (
      <p>
        {jobs.length
          ? "No matching workloads."
          : "No workloads yet. Activity will appear after an owner download or processing task."}
      </p>
    ) : (
      rows.map((j) => (
        <Line
          key={j.id}
          title={j.kind}
          badge={j.state}
          value={
            <button className="text" onClick={() => choose(j)}>
              View details
            </button>
          }
        >
          <small>{date(j.started)} · Owner service</small>
        </Line>
      ))
    );
  const gateBlock = (
    <article>
      <div className="row">
        <h2>Public AI availability</h2>
        <Badge>{state(g)}</Badge>
      </div>
      <p>{reason(g)}</p>
      <Line
        title="Manual pause"
        value={!g ? "Unavailable" : g.manual_pause ? "On" : "Off"}
      />
      <Line
        title="Last control change"
        value={g ? date(g.updated_at) : "Unavailable"}
      />
      <Line title="Automatic protection" value="90% of public budget" />
      <Line
        title="Remaining app budget"
        value={
          g
            ? Math.max(0, limits.neurons - usage(g)).toLocaleString() +
              " neurons"
            : "Unavailable"
        }
      />
      <div className="r-buttons">
        <button
          className="primary"
          disabled={!g || !!g.manual_pause || busy}
          onClick={() => ask(true)}
        >
          Pause public AI
        </button>
        <button
          disabled={!g || available(g) || busy}
          onClick={() => ask(false)}
        >
          Request resume
        </button>
      </div>
      {busy && <p role="status">Confirming change…</p>}
    </article>
  );
  return (
    <main className="m01 wide resources">
      {page !== home && (
        <button className="text back" onClick={() => go(home)}>
          ← Back to Resources
        </button>
      )}
      <div className="row">
        <div>
          <h1>{page}</h1>
          {page === home && (
            <p>Monitor your storage, AI usage and system capacity.</p>
          )}
        </div>
        <div className="r-buttons">
          {data && (
            <small>
              {stale ? "Last successful refresh" : "Updated"} {date(data.at)}
            </small>
          )}
          <button disabled={loading || busy} onClick={() => void reload()}>
            {loading ? "Refreshing…" : "↻  Refresh usage"}
          </button>
        </div>
      </div>
      {loading && !data && (
        <div className="r-skeleton" role="status">
          Loading resource usage…
        </div>
      )}
      {stale && (
        <Alert>
          Live usage is unavailable. Any figures below are cached. Refresh
          before making changes.
        </Alert>
      )}
      {note && (
        <div role="status" className="notice">
          {note}
        </div>
      )}
      {data && (
        <>
          {page === home && (
            <>
              <div className="r-protect">
                <div>
                  <strong>Zero-cost protection · ₹0 policy</strong>
                  <p>
                    Paid fallback is disabled. Work pauses when free capacity
                    cannot be confirmed.
                  </p>
                </div>
                {link(policy, "Protection policy")}
              </div>
              {!s || !g ? (
                <Alert>
                  Some resource information is unavailable. Affected operations
                  remain paused until verified.
                </Alert>
              ) : (
                g.reason !== "READY" && (
                  <Alert>
                    {reason(g)} Owner account controls remain available.
                  </Alert>
                )
              )}
              {s && fraction >= 0.85 && (
                <Alert>
                  {fraction >= 1
                    ? "Document storage limit reached. New uploads require free space."
                    : "Approaching the document storage limit."}{" "}
                  {link(storage, "View storage")}
                </Alert>
              )}
              <div className="r-grid">
                <Card
                  label="Document storage"
                  number={s ? size(bytes) : "Unavailable"}
                  detail={
                    s
                      ? size(Math.max(0, limits.bytes - bytes)) + " remaining"
                      : "250 MB limit"
                  }
                  percent={s ? bytes / limits.bytes : undefined}
                  onClick={() => go(storage)}
                />
                <Card
                  label="Managed documents"
                  number={s ? count + " / 100" : "Unavailable"}
                  detail={
                    s
                      ? Math.max(0, 100 - count) + " slots remaining"
                      : "100 document limit"
                  }
                  percent={s ? count / 100 : undefined}
                  onClick={() => go(storage)}
                />
                <Card
                  label="Public AI usage"
                  number={
                    g ? usage(g).toLocaleString() + " / 4,000" : "Unavailable"
                  }
                  detail="App budget · neurons today"
                  percent={g ? usage(g) / 4000 : undefined}
                  onClick={() => go(ai)}
                />
                <Card
                  label="Public AI availability"
                  number={state(g)}
                  detail="Manage access →"
                  status="Owner priority"
                  onClick={() => go(controls)}
                />
              </div>
              <small>
                {data.sample
                  ? "Local development · Encrypted local originals and temporary counters. "
                  : ""}
                Cloud provider totals are separate from these figures.
              </small>
              <div className="r-columns">
                <div>
                  <article>
                    <h2>Cloud resources</h2>
                    <Line
                      title="Public requests"
                      badge={
                        g
                          ? tone(g.admitted_dynamic_requests / 500)
                          : "Unavailable"
                      }
                      value={g ? g.admitted_dynamic_requests + " / 500" : null}
                    >
                      <small>App counter · UTC day</small>
                    </Line>
                    {[
                      "Workers account requests",
                      "D1 storage and rows",
                      "Workers AI consumption",
                    ].map((t) => (
                      <Line key={t} title={t} badge="Unverified" />
                    ))}
                    {link(ai, "AI & processing")}
                  </article>
                  <Local />
                </div>
                <div>
                  <article>
                    <h2>Recent workloads</h2>
                    {jobList(jobs.slice(0, 3))}
                    {link(workloads, "All workloads")}
                  </article>
                  <article>
                    <h2>Resource alerts</h2>
                    <p>{reason(g)}</p>
                    {link(controls, "Public access controls")}
                    <p>Provider billing verification is pending.</p>
                    {link(policy, "Review safeguards")}
                  </article>
                </div>
              </div>
            </>
          )}
          {page === storage && (
            <>
              <article>
                <h2>Product storage targets</h2>
                <Line
                  title="Prepared for owner downloads today"
                  value={
                    data.preparedBytes == null
                      ? "Unavailable"
                      : size(data.preparedBytes)
                  }
                />
                {s ? (
                  <>
                    <Line
                      title="Original documents"
                      value={size(s.bytes) + " / 250 MB"}
                      badge={stale ? "Cached" : tone(bytes / limits.bytes)}
                    />
                    <Meter value={bytes} max={limits.bytes} />
                    <Line
                      title="Remaining capacity"
                      value={size(Math.max(0, limits.bytes - bytes))}
                    />
                    <Line
                      title="Managed documents"
                      value={s.count + " / 100"}
                    />
                    <Line
                      title="Reserved originals"
                      value={s.heldCount + " · " + size(s.held)}
                    />
                  </>
                ) : (
                  <p>Usage unavailable</p>
                )}
                <Line title="Maximum individual file" value="10 MB" />
              </article>
              <article>
                <h2>Vault and database capacity</h2>
                <p>
                  Derived data and temporary copies also need storage. These are
                  app planning limits, not provider allowances.
                </p>
                {(["derived", "generated", "staging", "physical"] as const).map(
                  (key, i) => (
                    <Line
                      key={key}
                      title={
                        [
                          "Derived data and memory",
                          "Generated documents",
                          "Staged files",
                          "Physical vault",
                        ][i]
                      }
                      value={
                        (s?.[key] == null ? "Unavailable" : size(s[key])) +
                        " / " +
                        size(limits[key])
                      }
                    />
                  ),
                )}
                {s?.observed && (
                  <small>Physical observation {date(s.observed)}</small>
                )}
                <Line title="Cloudflare D1 account usage" badge="Unverified" />
              </article>
            </>
          )}
          {page === ai && (
            <>
              <article>
                <h2>Public cloud AI</h2>
                <Line
                  title="Public requests today"
                  value={
                    g ? g.admitted_dynamic_requests + " / 500" : "Unavailable"
                  }
                />
                <Line
                  title="Rate limit events"
                  value={g ? g.limited_windows : "Unavailable"}
                >
                  <small>Excludes retries during cooldown</small>
                </Line>
                <p>{reason(g)}</p>
                <Line title="App allocation" value="4,000 neurons / UTC day" />
                <Line
                  title="Accounted · held"
                  value={
                    g
                      ? g.settled_neurons + " · " + g.held_neurons + " neurons"
                      : "Unavailable"
                  }
                />
                <Line
                  title="Admitted public AI calls"
                  value={g ? g.admitted_ai_calls + " / 80" : "Unavailable"}
                />
                <Line
                  title="Provider capacity"
                  value={
                    g?.valid_until &&
                    g.valid_until > Date.now() &&
                    g.reason === "READY"
                      ? g.remaining_neurons + " neurons"
                      : "Unverified"
                  }
                />
                <Line
                  title="Next app reset"
                  value={
                    g
                      ? date(Date.parse(g.utc_day + "T00:00:00Z") + 86400000)
                      : "Unavailable"
                  }
                />
                {data.history.length > 1 && (
                  <>
                    <h2>Recorded days · past week</h2>
                    {data.history.map((d) => (
                      <Line
                        key={d.day}
                        title={d.day}
                        value={d.neurons + " neurons"}
                      >
                        <Meter value={d.neurons} max={4000} />
                      </Line>
                    ))}
                  </>
                )}
                {link(controls, "Manage access")}
              </article>
              <Local />
            </>
          )}
          {page === controls && (
            <>
              {gateBlock}
              <article>
                <h2>Resource protection policies</h2>
                <Line
                  title="Owner priority"
                  value="2,000 neurons for owner queries"
                />
                <Line title="Publication" value="1,000 neurons" />
                <Line title="Unallocated headroom" value="3,000 neurons" />
                <Line
                  title="Public status requests"
                  value="10 per minute per client · 4 concurrent"
                />
                <Line
                  title="Public AI"
                  value="2 concurrent · 50 neurons maximum per hold"
                />
                <p>
                  These are application safeguards. Shared provider limits can
                  still affect owner access.
                </p>
                {link(policy, "Zero-cost protection")}
              </article>
            </>
          )}
          {page === policy && (
            <>
              <div className="r-protect">
                <div>
                  <strong>₹0 additional spending</strong>
                  <p>
                    No paid upgrades or external confidential AI fallback. This
                    policy does not verify your provider billing settings.
                  </p>
                </div>
              </div>
              <article>
                <h2>Service eligibility</h2>
                {[
                  "Cloudflare Workers · Free",
                  "Cloudflare D1 · Free",
                  "Firebase Authentication · Spark",
                  "Cloudflare Workers AI · Free",
                  "Browser-local AI",
                ].map((name, i) => (
                  <Line
                    title={name}
                    key={name}
                    badge={
                      i === 4
                        ? "Not configured"
                        : i === 3 && !available(g)
                          ? "Blocked"
                          : "Pending verification"
                    }
                  >
                    <small>
                      {
                        [
                          "Request handling",
                          "Data storage",
                          "Owner sign-in",
                          "Approved public facts only",
                          "Private processing",
                        ][i]
                      }
                    </small>
                  </Line>
                ))}
              </article>
            </>
          )}
          {page === workloads && (
            <>
              <div className="r-grid">
                {[
                  "Running",
                  "Completed",
                  "Interrupted",
                  "Failed",
                  "Blocked",
                ].map((k) => (
                  <div key={k} className="r-card">
                    <span>{k}</span>
                    <b>
                      {data.jobs
                        ? jobs.filter((j) => j.state === k).length
                        : "—"}
                    </b>
                  </div>
                ))}
              </div>
              <article>
                <h2>Recent workloads</h2>
                <p>
                  Up to 100 recent operations · No document names or content
                </p>
                <div className="r-buttons">
                  <select
                    aria-label="Workload type"
                    value={kind}
                    onChange={(e) => filter(e.target.value)}
                  >
                    <option value="">All types</option>
                    {[...new Set(jobs.map((j) => j.kind))].map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Status"
                    value={status}
                    onChange={(e) => select(e.target.value)}
                  >
                    <option value="">All statuses</option>
                    {[
                      "Running",
                      "Completed",
                      "Interrupted",
                      "Failed",
                      "Blocked",
                    ].map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Date range"
                    value={days}
                    onChange={(e) => period(+e.target.value)}
                  >
                    {[1, 7, 30].map((n) => (
                      <option value={n} key={n}>
                        Last {n} days
                      </option>
                    ))}
                  </select>
                </div>
                {jobList(shown)}
              </article>
            </>
          )}
        </>
      )}
      {confirm !== null && (
        <Popup
          title={confirm ? "Pause public AI?" : "Resume public AI?"}
          close={() => {
            if (!busy) ask(null);
          }}
        >
          <p>
            {confirm
              ? "Visitors will temporarily lose access to AI responses. Eligible owner operations remain available where capacity permits."
              : "Resuming requires verified free capacity. The request cannot override automatic protections."}
          </p>
          <p>{reason(g)}</p>
          <div className="actions">
            <button disabled={busy} onClick={() => ask(null)}>
              Cancel
            </button>
            <button
              disabled={busy || !g}
              className="primary"
              onClick={() => void change()}
            >
              {busy
                ? "Checking…"
                : confirm
                  ? "Pause public AI"
                  : "Request resume"}
            </button>
          </div>
        </Popup>
      )}
      {chosen && (
        <Popup title={chosen.kind} close={() => choose(null)}>
          <Badge>{chosen.state}</Badge>
          <Line title="Started" value={date(chosen.started)} />
          <Line
            title="Duration"
            value={(chosen.ended ?? Date.now()) - chosen.started + " ms"}
          />
          <Line title="Size" value={size(chosen.bytes)} />
          <Line title="Temporary data" value="No file staged" />
          <p>
            {chosen.state === "Completed"
              ? "The original was prepared for transfer. Browser download completion is not tracked."
              : chosen.state === "Running"
                ? "Preparation is in progress."
                : "The original is unchanged. Check capacity and request the download again from Workspace."}
          </p>
          <div className="actions">
            <button onClick={() => choose(null)}>Close</button>
          </div>
        </Popup>
      )}
    </main>
  );
}
