import { useEffect, useState, useRef, type FormEvent } from "react";
import { dateTime, type Item } from "../../../shared/resources";

type Grant = {
  id: string;
  name: string;
  created: number;
  expires: number;
  status: string;
  resources: { name: string; action: string }[];
};
type Mode = "list" | "create" | "generated" | "details" | "revoke";
const base = "/api/v1/owner/";
const action = (r: Item) =>
  r.kind === "DOCUMENT" ? "DOWNLOAD_ORIGINAL" : "VIEW_CONTENT";
const state = (g: Grant) =>
  g.status === "Active" && g.expires <= Date.now() ? "Expired" : g.status;
const states = ["Active", "Expired", "Revoked"];
const local = (t: number) =>
  new Date(t - new Date(t).getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);

export function Links({
  csrf,
  refresh,
}: {
  csrf: string;
  refresh: () => void;
}) {
  const [mode, setMode] = useState<Mode>("list");
  const [grants, setGrants] = useState<Grant[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [filter, setFilter] = useState(""),
    [search, setSearch] = useState(""),
    [query, setQuery] = useState("");
  const [selected, select] = useState<string[]>([]);
  const [expiry, setExpiry] = useState(local(Date.now() + 86400000));
  const [url, setUrl] = useState(""),
    [copied, copy] = useState("");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true);
  const [focusId, focus] = useState("");
  const current = grants.find((g) => g.id === focusId);
  const modal = useRef<HTMLDialogElement>(null);
  const requestKey = useRef<string>("");
  const picked = items.filter((r) => selected.includes(r.id));
  const visible = grants.filter(
    (g) =>
      (!filter || state(g) === filter) &&
      g.name.toLowerCase().includes(search.toLowerCase()),
  );
  async function load() {
    try {
      const [a, b] = await Promise.all(
        ["grants", "resources"].map((path) =>
          fetch(base + path, { cache: "no-store" }),
        ),
      );
      if (a.status === 401 || b.status === 401) refresh();
      if (!a.ok || !b.ok) throw Error();
      const rows: Grant[] = await a.json();
      let cursor = a.headers.get("X-Before-Grant");
      while (cursor) {
        const page = await fetch(base + "grants", {
          headers: { "X-Before-Grant": cursor },
          cache: "no-store",
        });
        if (!page.ok) throw Error();
        rows.push(...(await page.json()));
        cursor = page.headers.get("X-Before-Grant");
      }
      setGrants(rows);
      setItems((await b.json()).filter((r: Item) => r.eligible));
    } catch {
      setError("Couldn’t load shared links. Refresh the page to retry.");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (["generated", "details", "revoke"].includes(mode))
      modal.current?.showModal();
    else modal.current?.close();
  }, [mode]);
  function close() {
    if (busy) return;
    setUrl("");
    copy("");
    setError("");
    setMode("list");
    select([]);
    setQuery("");
    void load();
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get("name") || "").trim();
    const expires = new Date(expiry).valueOf();
    if (
      !name ||
      !picked.length ||
      !Number.isFinite(expires) ||
      expires <= Date.now() ||
      expires > Date.now() + 604800000
    ) {
      setError(
        "Enter a name, select resources and choose a future time within seven days.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch(base + "grants", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf,
          "Idempotency-Key": requestKey.current,
        },
        body: JSON.stringify({
          name,
          expires,
          scopes: picked.map((r) => ({
            id: r.id,
            version: r.version,
            revision: r.revision,
            action: action(r),
          })),
        }),
      });
      if (res.status === 401) refresh();
      if (!res.ok) throw Error();
      const data = await res.json();
      setUrl(data.url);
      setMode("generated");
    } catch {
      setError(
        "Creation couldn’t be confirmed. Check the link list before creating a new one.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function revoke() {
    if (!current || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(base + "grants/" + current.id, {
        method: "DELETE",
        headers: { "X-CSRF-Token": csrf },
      });
      if (res.status === 401) refresh();
      if (!res.ok) throw Error();
      setGrants((rows) =>
        rows.map((g) =>
          g.id === current.id ? { ...g, status: "Revoked" } : g,
        ),
      );
      setMode("list");
    } catch {
      setError("Revocation couldn’t be confirmed. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  const alert = error && <div role="alert">{error}</div>;
  if (mode === "create")
    return (
      <main className="m01 narrow">
        <div>
          <h1>Create sharing link</h1>
          <p>Choose exactly what a visitor can access and for how long.</p>
        </div>
        <div className="notice">
          Private identity documents and confidential resources cannot be
          shared.
        </div>
        <form onSubmit={submit}>
          <article>
            <h2>Link details</h2>
            <label>
              Link name
              <input
                name="name"
                placeholder="Resume for recruiter"
                maxLength={80}
                required
              />
            </label>
            <label>
              Expires at
              <input
                type="datetime-local"
                value={expiry}
                required
                onChange={(e) => setExpiry(e.target.value)}
              />
            </label>
            <small>
              {Intl.DateTimeFormat().resolvedOptions().timeZone} · Maximum seven
              days
            </small>
            <div className="quick">
              {[1, 24, 168].map((n) => (
                <button
                  type="button"
                  key={n}
                  onClick={() => setExpiry(local(Date.now() + n * 3600000))}
                >
                  {n === 1 ? "1 hour" : n === 24 ? "24 hours" : "7 days"}
                </button>
              ))}
            </div>
          </article>
          <article>
            <h2>Resource selection · {picked.length} selected</h2>
            <p>
              Only restricted items can be shared. Each selection grants the
              permission shown.
            </p>
            <input
              aria-label="Search resources"
              placeholder="Search resources"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {items
              .filter((r) => r.name.toLowerCase().includes(query.toLowerCase()))
              .map((r) => (
                <label className="pick" key={r.id}>
                  <input
                    type="checkbox"
                    checked={selected.includes(r.id)}
                    onChange={(e) =>
                      select(
                        e.target.checked
                          ? [...selected, r.id]
                          : selected.filter((id) => id !== r.id),
                      )
                    }
                  />
                  <span>
                    {r.name}
                    <small>
                      {r.kind === "DOCUMENT"
                        ? "Download original"
                        : "View knowledge"}
                    </small>
                  </span>
                </label>
              ))}
            {!items.some((r) =>
              r.name.toLowerCase().includes(query.toLowerCase()),
            ) && <p>No matching resources</p>}
          </article>
          {alert}
          <div className="actions">
            <button type="button" disabled={busy} onClick={close}>
              Cancel
            </button>
            <button className="primary" disabled={busy || !picked.length}>
              {busy ? "Creating…" : "Generate secure link"}
            </button>
          </div>
        </form>
      </main>
    );
  return (
    <main className="m01 wide">
      <div className="row">
        <div>
          <h1>Shared Links</h1>
          <p>Manage who can access your shared information and documents.</p>
        </div>
        <button
          className="primary"
          disabled={loading || !items.length}
          onClick={() => {
            setError("");
            requestKey.current = crypto.randomUUID();
            setExpiry(local(Date.now() + 86400000));
            setMode("create");
          }}
        >
          ＋ Create sharing link
        </button>
      </div>
      {mode === "list" && alert}
      {loading ? (
        <p role="status">Loading links…</p>
      ) : !grants.length ? (
        <article className="empty">
          <span aria-hidden="true">↗</span>
          <h2>No sharing links yet</h2>
          <p>Create temporary links for selected documents and knowledge.</p>
        </article>
      ) : (
        <>
          <div className="summary">
            {states.map((s) => (
              <article key={s}>
                <span className={"pill " + s}>{s}</span>
                <strong>{grants.filter((g) => state(g) === s).length}</strong>
              </article>
            ))}
          </div>
          <article>
            <div className="filters">
              <input
                type="search"
                aria-label="Search links"
                placeholder="Search by link name"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select
                aria-label="Status"
                onChange={(e) => setFilter(e.target.value)}
                value={filter}
              >
                <option value="">All statuses</option>
                {states.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
            <div className="linkrow headings">
              {[
                "Link name",
                "Resources",
                "Permissions",
                "Created",
                "Expires",
                "Status",
                "Actions",
              ].map((h) => (
                <b key={h}>{h}</b>
              ))}
            </div>
            {visible.map((g) => (
              <div className="linkrow" key={g.id}>
                <strong>{g.name}</strong>
                <span>{g.resources.length} selected</span>
                <span>
                  {[
                    ...new Set(
                      g.resources.map((s) =>
                        s.action === "VIEW_CONTENT" ? "View" : "Download",
                      ),
                    ),
                  ].join(", ")}
                </span>
                <span>
                  <small>Created </small>
                  {dateTime(g.created)}
                </span>
                <span>
                  <small>Expires </small>
                  {dateTime(g.expires)}
                </span>
                <span className={"pill " + state(g)}>{state(g)}</span>
                <div>
                  <button
                    className="text"
                    onClick={() => {
                      focus(g.id);
                      setMode("details");
                    }}
                  >
                    View details
                  </button>
                  {state(g) === "Active" && (
                    <button
                      className="text red"
                      onClick={() => {
                        focus(g.id);
                        setMode("revoke");
                      }}
                    >
                      Revoke access
                    </button>
                  )}
                </div>
              </div>
            ))}
            {!visible.length && <p>No matching links</p>}
          </article>
        </>
      )}
      <dialog
        ref={modal}
        aria-labelledby="grant-title"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
      >
        {mode === "generated" ? (
          <>
            <span className="pill Active">Created</span>
            <h2 id="grant-title">Sharing link created</h2>
            <p>
              {picked.length} resources · Expires{" "}
              {dateTime(new Date(expiry).valueOf())}
            </p>
            <ul>
              {picked.map((r) => (
                <li key={r.id}>
                  {r.name} · {r.kind === "DOCUMENT" ? "Download" : "View"}
                </li>
              ))}
            </ul>
            <label>
              One-time display
              <input readOnly value={url} onFocus={(e) => e.target.select()} />
            </label>
            <div className="notice expired">
              Anyone with this link can access the selected resources until
              expiry or revocation. Copy it now. Local links work only on this
              computer.
            </div>
            <div className="actions">
              <button onClick={close}>Done</button>
              <button
                className="primary"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(url);
                    copy("Copied");
                  } catch {
                    copy("Select and copy the link manually");
                  }
                }}
              >
                Copy link
              </button>
            </div>
            <p role="status">{copied}</p>
          </>
        ) : (
          current && (
            <>
              <span className={"pill " + state(current)}>{state(current)}</span>
              <h2 id="grant-title">
                {mode === "revoke" ? "Revoke shared access?" : current.name}
              </h2>
              {mode === "revoke" ? (
                <p>
                  Visitors will immediately lose access to{" "}
                  {current.resources.length} resources in “{current.name}”.
                  Already downloaded copies cannot be recalled.
                </p>
              ) : (
                <>
                  <p>
                    Created {dateTime(current.created)}
                    <br />
                    Expires {dateTime(current.expires)}
                  </p>
                  {current.resources.map((r, i) => (
                    <div className="pick" key={i}>
                      {r.name} ·{" "}
                      {r.action === "VIEW_CONTENT" ? "View" : "Download"}
                    </div>
                  ))}
                </>
              )}
              {alert}
              <div className="actions">
                <button disabled={busy} onClick={close}>
                  {mode === "revoke" ? "Cancel" : "Close"}
                </button>
                {state(current) === "Active" && (
                  <button
                    className="danger"
                    disabled={busy}
                    onClick={() =>
                      mode === "revoke" ? revoke() : setMode("revoke")
                    }
                  >
                    {busy ? "Revoking…" : "Revoke access"}
                  </button>
                )}
              </div>
            </>
          )
        )}
      </dialog>
    </main>
  );
}
