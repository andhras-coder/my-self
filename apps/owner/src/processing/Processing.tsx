import { useEffect, useRef, useState } from "react";
import { original, sha256, dateTime } from "../../../shared/resources";
import type { Doc } from "../vault/Vault";
import { extract, pdfFile, raster, type Section } from "./extract";
import "material-symbols/outlined.css";
import "./processing.css";
const icon = (name: string) => (
  <i aria-hidden="true" className="material-symbols-outlined">
    {name}
  </i>
);
export type Job = {
  knowledgeReviewed?: number;
  id: string;
  document: string;
  state: string;
  started: number;
  reason?: string;
  mode: string;
  pages: number;
  bytes: number;
  sha256: string;
  ocr?: boolean;
};
const ready = (j: Job) => ["Completed", "Review required"].includes(j.state);
const flagged = (s: Section) =>
  !s.text.trim() ||
  !!s.warnings?.length ||
  (s.ocr &&
    ((s.confidence ?? 0) < 90 || s.regions?.some((r) => r.confidence < 90)));
const active = (j: Job) => ["Pending", "Processing"].includes(j.state);
const method = (d: Doc, j?: Job) =>
  j?.ocr || j?.mode === "OCR" || ["jpg", "png", "jpeg"].includes(d.type)
    ? "OCR"
    : d.type === "xlsx"
      ? "Spreadsheet extraction"
      : "Text extraction";
const action = (j?: Job) =>
  !j
    ? "Process Document"
    : active(j)
      ? "View Progress"
      : j.state === "Failed"
        ? "View Error"
        : j.state === "Blocked"
          ? "View Reason"
          : j.state === "Review required"
            ? "Review Extraction"
            : ready(j)
              ? "View Extract"
              : "History";
function ExtractedContent({ text, search }: { text: string; search: string }) {
  const match = (value: string) =>
    value.toLowerCase().includes(search.toLowerCase());
  const lines = text.split("\n");
  const output = [];
  for (let i = 0; i < lines.length;) {
    const start = i;
    const columns = lines[i].split("\t").length;
    if (columns > 1) {
      while (i < lines.length && lines[i].split("\t").length === columns) i++;
      const rows = lines.slice(start, i);
      if (!rows.some(match)) continue;
      if (rows.length > 1) {
        output.push(
          <div key={start} style={{ overflowX: "auto" }}>
            <table aria-label="Extracted table">
              <tbody>
                {rows.map((row, r) => (
                  <tr key={r}>
                    {row.split("\t").map((cell, c) => (
                      <td key={c}>{cell || "—"}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
      } else output.push(<pre key={start}>{rows[0]}</pre>);
    } else {
      while (i < lines.length && !lines[i].includes("\t")) i++;
      const value = lines.slice(start, i).join("\n").trim();
      if (value && match(value)) output.push(<pre key={start}>{value}</pre>);
    }
  }
  return output.length ? <>{output}</> : <pre>No readable matching text</pre>;
}
function badge(state: string) {
  return (
    <span className="jobBadge" data-state={state}>
      {icon(
        (
          {
            Completed: "check_circle",
            Processing: "sync",
            Pending: "schedule",
            Blocked: "block",
            Failed: "error",
            "Review required": "rate_review",
          } as Record<string, string>
        )[state] || "description",
      )}
      {state}
    </span>
  );
}
function Source({
  doc,
  index,
  refresh,
}: {
  doc: Doc;
  index: number;
  refresh: () => void;
}) {
  const [url, set] = useState(""),
    [text, note] = useState("Loading original…");
  useEffect(() => {
    let alive = true,
      src = "";
    async function read() {
      if (!["pdf", "png", "jpg", "jpeg", "txt"].includes(doc.type))
        return note("Original available in Document Vault.");
      const blob = await original(doc, "owner", refresh);
      if (doc.type === "pdf") {
        const pdf = await pdfFile(blob);
        try {
          const canvas = await raster(await pdf.getPage(index + 1));
          if (alive)
            canvas.toBlob((b) => {
              if (alive && b) {
                src = URL.createObjectURL(b);
                set(src);
              }
            });
        } finally {
          await pdf.loadingTask.destroy();
        }
      } else if (doc.type === "txt") {
        const t = await blob.text();
        if (alive) note(t);
      } else if (alive) {
        src = URL.createObjectURL(
          blob.slice(
            0,
            blob.size,
            doc.type === "png" ? "image/png" : "image/jpeg",
          ),
        );
        set(src);
      }
    }
    read().catch(() => note("Preview unavailable."));
    return () => {
      alive = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [doc, index]);
  return url ? <img alt="Original page" src={url} /> : <pre>{text}</pre>;
}
export function Processing({
  knowledge,
  csrf,
  refresh,
  go,
  initial,
}: {
  csrf: string;
  refresh: () => void;
  go: (name: string) => void;
  initial?: string;
  knowledge: (entry: import("../knowledge/Knowledge").Entry) => void;
}) {
  const [docs, setDocs] = useState<Doc[]>([]),
    [jobs, update] = useState<Job[]>([]),
    [screen, view] = useState("home"),
    [chosen, choose] = useState(initial || ""),
    [mode, select] = useState("Auto"),
    [search, find] = useState(""),
    [status, filter] = useState(""),
    [kind, methodFilter] = useState(""),
    [sort, order] = useState("Recent"),
    [error, fail] = useState(""),
    [loading, load] = useState(true);
  const [result, set] = useState<Section[]>([]),
    [index, page] = useState(0),
    [reveal, show] = useState(false),
    [tab, switchTab] = useState("Extracted Text"),
    [step, progress] = useState(0),
    [message, tell] = useState(""),
    [busy, wait] = useState(false);
  const request = useRef<AbortController | null>(null),
    revision = useRef(0);
  const doc = docs.find((d) => d.id === chosen),
    history = jobs.filter((j) => j.document === chosen),
    job = history[0],
    section = result[index];
  const base = "/api/v1/owner/processing/jobs";
  async function api(path = "", method = "GET", data?: unknown, hash?: string) {
    const headers = new Headers({ "X-CSRF-Token": csrf });
    if (data)
      headers.set(
        "Content-Type",
        hash ? "application/octet-stream" : "application/json",
      );
    if (hash) headers.set("X-Chunk-SHA256", hash);
    const r = await fetch(base + path, {
      method,
      headers,
      body: data instanceof ArrayBuffer ? data : JSON.stringify(data),
      cache: "no-store",
    });
    if (r.status === 401) refresh();
    if (!r.ok)
      throw Error(
        r.status === 413
          ? "Limit"
          : r.status === 409
            ? "Another job is active or the document changed. Check the queue."
            : "Processing unavailable. Try again.",
      );
    return hash === "read" ? r.arrayBuffer() : r.json();
  }
  function change(next: string) {
    revision.current++;
    view(next);
    fail("");
    find("");
    page(0);
    show(false);
    set([]);
    switchTab("Extracted Text");
  }
  async function results(j: Job) {
    change("results");
    const current = revision.current;
    try {
      const parts = [];
      for (let i = 0; i < j.bytes; i += 262144)
        parts.push(
          await api(
            "/" + j.id + "/text-chunks/" + parts.length,
            "GET",
            undefined,
            "read",
          ),
        );
      const data = await new Blob(parts).arrayBuffer();
      if ((await sha256(data)) !== j.sha256) throw Error();
      if (current === revision.current)
        set(JSON.parse(new TextDecoder().decode(data)));
    } catch {
      if (current === revision.current)
        fail("Could not verify extraction. Reopen the current version.");
    }
  }
  function open(d: Doc, j?: Job) {
    choose(d.id);
    select("Auto");
    if (j && ready(j)) void results(j);
    else
      change(
        !j
          ? "select"
          : active(j)
            ? "queue"
            : j.reason && j.state !== "Cancelled"
              ? "error"
              : "history",
      );
  }
  async function reload(first = false) {
    try {
      const [res, list] = await Promise.all([
        fetch("/api/v1/owner/documents"),
        api(),
      ]);
      if (!res.ok) throw Error();
      const files: Doc[] = await res.json();
      setDocs(files);
      update(list.items);
      const d = files.find((d) => d.id === initial);
      if (first && d)
        open(
          d,
          list.items.find((j: Job) => j.document === initial),
        );
    } catch {
      fail("Processing data unavailable. Retry in a moment.");
    } finally {
      load(false);
    }
  }
  useEffect(() => {
    void reload(true);
    return () => {
      request.current?.abort();
      revision.current++;
    };
  }, []);
  useEffect(() => {
    if (busy || !jobs.some(active)) return;
    const id = setInterval(() => void reload(), 5000);
    return () => clearInterval(id);
  }, [jobs, busy]);
  async function run(retry = false, override?: string) {
    if (!doc || busy) return;
    const controller = new AbortController();
    request.current = controller;
    const signal = controller.signal;
    let id = "",
      timeout = false;
    const timer = setTimeout(() => {
      timeout = true;
      controller.abort();
    }, 540000);
    wait(true);
    change("progress");
    progress(3);
    tell("Document validation");
    try {
      const start: Job = await api(
        retry ? "/" + job.id + "/retry" : "",
        "POST",
        { document: doc.id, version: doc.version, mode: override || mode },
      );
      id = "/" + start.id;
      signal.throwIfAborted();
      const file = await original(doc, "owner", refresh);
      signal.throwIfAborted();
      progress(18);
      await api(id + "/stage", "POST", { begin: true });
      signal.throwIfAborted();
      const parts = await Promise.race([
        extract(file, doc.type, start.mode, signal, (i, n) => {
          tell("Processing page " + i + " of " + n);
          progress(25 + Math.floor((50 * (i - 1)) / n));
        }),
        new Promise<never>((_, reject) =>
          signal.addEventListener("abort", () => reject(Error("Interrupted")), {
            once: true,
          }),
        ),
      ]);
      if (!parts.some((p) => p.text.trim())) throw Error("No text");
      tell("Structure cleanup");
      progress(78);
      const bytes = new TextEncoder().encode(JSON.stringify(parts));
      await api(id + "/stage", "POST", { bytes: bytes.length });
      tell("Saving extracted text");
      progress(86);
      for (let i = 0; i < bytes.length; i += 262144) {
        signal.throwIfAborted();
        const chunk = bytes.slice(i, i + 262144).buffer;
        await api(
          id + "/text-chunks/" + i / 262144,
          "PUT",
          chunk,
          await sha256(chunk),
        );
      }
      const hash = await sha256(bytes.buffer);
      signal.throwIfAborted();
      const saved = await api(id + "/finalize", "POST", { sha256: hash });
      progress(100);
      await reload();
      change("results");
      set(parts);
      update((old) => [saved, ...old.filter((j) => j.id !== saved.id)]);
    } catch (e) {
      if (id) {
        try {
          if (signal.aborted && !timeout) await api(id, "DELETE");
          else
            await api(id + "/failure", "POST", {
              reason: timeout
                ? "Timeout"
                : e instanceof Error
                  ? e.message
                  : "Interrupted",
            });
          await reload();
          change(signal.aborted && !timeout ? "home" : "error");
        } catch {
          change("home");
          fail("Job interrupted. Check the queue before retrying.");
        }
      } else {
        change("home");
        fail(e instanceof Error ? e.message : "Unable to start.");
      }
    } finally {
      clearTimeout(timer);
      wait(false);
      request.current = null;
    }
  }
  const latest = docs.map((d) => ({
    d,
    j: jobs.find((j) => j.document === d.id),
  }));
  const rows = latest
    .filter(
      ({ d, j }) =>
        [d.title, d.name]
          .join(" ")
          .toLowerCase()
          .includes(search.toLowerCase()) &&
        (screen === "select" ||
          ((!status || (j?.state || "Not processed") === status) &&
            (!kind || method(d, j) === kind))),
    )
    .sort((a, b) =>
      sort === "Name"
        ? a.d.title.localeCompare(b.d.title)
        : (b.j?.started || 0) - (a.j?.started || 0),
    );
  const count = (states: string[]) =>
    latest.filter((r) => r.j && states.includes(r.j.state)).length;
  const back = (
    <button
      className="back"
      onClick={() => {
        change("home");
        void reload();
      }}
    >
      ← Back to Document Processing
    </button>
  );
  const start = (d?: Doc) => {
    choose(d?.id || "");
    select("Auto");
    change("select");
  };
  const searchBox = (
    <input
      type="search"
      placeholder="Search by document name…"
      value={search}
      onChange={(e) => find(e.target.value)}
    />
  );
  const stats = (items: (string | number)[][]) => (
    <div className="pstats">
      {items.map(([name, n, desc], i) => (
        <article key={name}>
          {icon(
            ["description", "check_circle", "progress_activity", "warning"][i],
          )}
          <small>{name}</small>
          <strong>{n}</strong>
          {desc}
        </article>
      ))}
    </div>
  );
  return (
    <main className={"processing " + screen}>
      {error && (
        <div role="alert">
          {error}
          <button
            onClick={() => {
              change("home");
              void reload();
            }}
          >
            Retry
          </button>
        </div>
      )}
      {loading ? (
        <article>Loading documents…</article>
      ) : screen === "home" || screen === "select" ? (
        <>
          <div className="pline">
            <div>
              <h1>Document Processing</h1>
              <p>
                Extract readable text, run local OCR on scanned files, and
                review extracted results.
              </p>
            </div>
            <div>
              <button onClick={() => change("queue")}>
                {icon("queue")}Queue &amp; Limits
              </button>
              <button
                className="accent"
                disabled={!docs.length}
                onClick={() => start()}
              >
                ＋ Process Document
              </button>
            </div>
          </div>
          {stats([
            ["Total Documents", docs.length, "In Document Vault"],
            ["Completed", count(["Completed"]), "Extracted successfully"],
            [
              "Processing",
              count(["Pending", "Processing"]),
              "Active & pending",
            ],
            [
              "Needs Attention",
              count(["Review required", "Blocked", "Failed"]),
              "Review, failed, or blocked",
            ],
          ])}
          <div className="info">
            {icon("shield_lock")}All text extraction and OCR runs locally in
            your browser. Extracted content is stored separately from original
            files.
          </div>
          <div className="pline">
            {searchBox}
            <select
              aria-label="Status"
              value={status}
              onChange={(e) => filter(e.target.value)}
            >
              <option value="">All statuses</option>
              {[
                "Not processed",
                "Pending",
                "Processing",
                "Completed",
                "Review required",
                "Failed",
                "Blocked",
                "Cancelled",
              ].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <select
              aria-label="Method"
              value={kind}
              onChange={(e) => methodFilter(e.target.value)}
            >
              <option value="">All methods</option>
              {["Text extraction", "OCR", "Spreadsheet extraction"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <select
              aria-label="Sort"
              value={sort}
              onChange={(e) => order(e.target.value)}
            >
              <option value="Recent">Recently updated</option>
              <option>Name</option>
            </select>
          </div>
          {!rows.length ? (
            <article className="empty">
              <h2>
                {docs.length
                  ? "No matches found"
                  : "Your document vault is empty"}
              </h2>
              <button
                onClick={() => {
                  if (!docs.length) go("Document Vault");
                  filter("");
                  methodFilter("");
                  find("");
                }}
              >
                {docs.length ? "Clear filters" : "Open Document Vault"}
              </button>
            </article>
          ) : (
            <article className="plist">
              <div className="prow headings">
                <b>Document</b>
                <b>Method</b>
                <b>Status</b>
                <b>Last Processed</b>
                <b>Actions</b>
              </div>
              {rows.map(({ d, j }) => (
                <div key={d.id} className="prow">
                  <strong>
                    {icon(
                      d.locked
                        ? "lock"
                        : d.type === "pdf"
                          ? "picture_as_pdf"
                          : d.type === "xlsx"
                            ? "table_chart"
                            : d.type === "txt"
                              ? "text_snippet"
                              : d.type === "docx"
                                ? "article"
                                : "image",
                    )}
                    {d.title}
                    <small>
                      {d.type.toUpperCase()} · Version {d.number}
                    </small>
                  </strong>
                  <span>{method(d, j)}</span>
                  {badge(j?.state || "Not processed")}
                  <small>{j ? dateTime(j.started) : "—"}</small>
                  <div>
                    <button
                      className={j?.state === "Review required" ? "accent" : ""}
                      onClick={() => open(d, j)}
                    >
                      {action(j)}
                    </button>
                    {j && (
                      <button
                        className="back"
                        onClick={() => {
                          choose(d.id);
                          change("history");
                        }}
                      >
                        History
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </article>
          )}
          {screen === "select" && (
            <div className="shade">
              <section
                role="dialog"
                aria-label="Select Document for Processing"
              >
                <div className="pline">
                  <h2>Select Document for Processing</h2>
                  <button onClick={() => change("home")}>×</button>
                </div>
                <p className="info">
                  Private Local Processing · Extraction and OCR run in your
                  browser.
                </p>
                {searchBox}
                <div className="choices">
                  {rows.map(({ d, j }) => (
                    <label key={d.id}>
                      <input
                        type="radio"
                        name="document"
                        checked={chosen === d.id}
                        onChange={() => {
                          choose(d.id);
                          select("Auto");
                        }}
                      />
                      <strong>
                        {d.title}
                        <small>
                          {d.classification} · {d.type.toUpperCase()}
                        </small>
                      </strong>
                      {badge(j?.state || "Not processed")}
                    </label>
                  ))}
                </div>
                <h3>Processing Method</h3>
                {["Auto", "Text", "OCR"].map((m, i) => (
                  <label key={m}>
                    <input
                      type="radio"
                      name="mode"
                      disabled={
                        !!doc &&
                        ((m === "OCR" &&
                          !["pdf", "png", "jpg", "jpeg"].includes(doc.type)) ||
                          (m === "Text" &&
                            ["png", "jpg", "jpeg"].includes(doc.type)))
                      }
                      checked={mode === m}
                      onChange={() => select(m)}
                    />
                    {
                      [
                        "Automatic detection · Recommended",
                        "Text extraction",
                        "Optical Character Recognition (English + Telugu)",
                      ][i]
                    }
                  </label>
                ))}
                <div className="pline">
                  <button onClick={() => change("home")}>Cancel</button>
                  <button
                    disabled={!doc || busy}
                    className="accent"
                    onClick={() => void run()}
                  >
                    Start Processing
                  </button>
                </div>
              </section>
            </div>
          )}
        </>
      ) : screen === "progress" ? (
        <>
          <h1>Processing Document</h1>
          {doc?.title}
          <article>
            <div className="pline">
              <strong>{message}</strong>
              {step}%
            </div>
            <progress value={step} max={100} />
            <p className="info">
              Keep this tab open while local processing runs.
            </p>
            {[
              "Document validation",
              "Format inspection",
              "Text extraction or OCR",
              "Structure cleanup",
              "Saving extracted text",
              "Completion",
            ].map((s, i) => (
              <p key={s}>
                {step >= [18, 25, 78, 86, 100, 100][i] ? "✓" : i + 1}　{s}
              </p>
            ))}
            <button
              onClick={() => {
                if (
                  confirm(
                    "Cancel processing? Your original will remain available.",
                  )
                )
                  request.current?.abort();
              }}
            >
              Cancel Processing
            </button>
          </article>
        </>
      ) : (
        <>
          {back}
          {screen === "queue" ? (
            <>
              <div className="pline">
                <h1>Processing Queue &amp; Resource Limits</h1>
                <button onClick={() => go("Resources")}>
                  View Resource Usage
                </button>
              </div>
              {stats([
                [
                  "Active",
                  jobs.filter(active).length + " / 1",
                  "Single local task",
                ],
                ["Pending", count(["Pending"]), "Awaiting output"],
                ["Attempts", jobs.length, "Retained history"],
                ["Execution", "Local", "Browser only"],
              ])}
              <article>
                <h2>Active &amp; Queued Operations</h2>
                {!jobs.some(active) && <p>No active jobs</p>}
                {jobs.filter(active).map((j) => (
                  <div className="pline" key={j.id}>
                    {docs.find((d) => d.id === j.document)?.title}
                    {badge(j.state)}
                    <button
                      onClick={async () => {
                        if (confirm("Cancel this job?"))
                          try {
                            await api("/" + j.id, "DELETE");
                            await reload();
                          } catch {
                            fail("Unable to cancel.");
                          }
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                ))}
              </article>
            </>
          ) : (
            doc &&
            job &&
            (screen === "history" ? (
              <>
                <div className="pline">
                  <h1>Processing Details &amp; History</h1>
                  <button className="accent" onClick={() => start(doc)}>
                    Reprocess Document
                  </button>
                </div>
                <article>
                  {doc.title} · Version {doc.number} · {method(doc, job)}
                </article>
                <article>
                  <h2>Processing Attempts</h2>
                  {history.map((j, i) => (
                    <div className="pline attempt" key={j.id}>
                      Attempt #{history.length - i} · {dateTime(j.started)}{" "}
                      {badge(j.state)}
                      {i === 0 && j.state !== "Cancelled" && (
                        <button onClick={() => open(doc, j)}>
                          {action(j)}
                        </button>
                      )}
                    </div>
                  ))}
                </article>
              </>
            ) : screen === "error" ? (
              <>
                <h1>
                  {job.state === "Blocked"
                    ? "Blocked & Unsupported Document"
                    : "Processing Failed"}
                </h1>
                <article className="problem">
                  <h2>
                    {doc.title} · {job.reason}
                  </h2>
                  <p className="info">
                    {job.reason === "Protected"
                      ? "Choose an authorized, unlocked copy."
                      : job.state === "Blocked"
                        ? "This file cannot be processed safely. Check the format and processing limits."
                        : "The original is unchanged. Retry processing directly from the vault."}
                  </p>
                  <div className="pline">
                    <button onClick={() => go("Document Vault")}>
                      Open Document Vault
                    </button>
                    <button onClick={() => change("history")}>
                      View History
                    </button>
                    {job.state === "Failed" && (
                      <button className="accent" onClick={() => void run(true)}>
                        Retry Processing
                      </button>
                    )}
                  </div>
                </article>
              </>
            ) : (
              <>
                <div className="pline">
                  <h1>
                    {job.ocr ? "OCR Review · " : ""}
                    {doc.title}
                  </h1>
                  {badge(job.state)}
                  {section &&
                    job.state === "Completed" &&
                    (!doc.locked || reveal) && (
                      <button
                        className="accent"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          const selected =
                            window.getSelection()?.toString().trim() || "";
                          knowledge({
                            id: doc.id,
                            page: index,
                            excerpt:
                              selected && section.text.includes(selected)
                                ? selected
                                : "",
                            version: doc.version,
                          });
                        }}
                      >
                        Create Knowledge
                      </button>
                    )}
                  <small>
                    {job.state === "Review required"
                      ? "Extraction review required"
                      : job.knowledgeReviewed
                        ? "Knowledge reviewed"
                        : "Knowledge pending review"}
                  </small>
                  <button onClick={() => go("Document Vault")}>
                    Document Vault
                  </button>
                  <button onClick={() => change("history")}>
                    Processing History
                  </button>
                  {doc.locked ? (
                    <button className="accent" onClick={() => show(!reveal)}>
                      {reveal ? "Hide" : "Reveal"} Extracted Content
                    </button>
                  ) : (
                    <button
                      onClick={() =>
                        navigator.clipboard
                          .writeText(result.map((s) => s.text).join("\n"))
                          .catch(() => fail("Clipboard unavailable."))
                      }
                    >
                      Copy Extracted Text
                    </button>
                  )}
                </div>
                <div className="info">
                  {doc.locked
                    ? "Private · Owner only. Sharing and publication are disabled."
                    : "Extracted text is stored separately from the original. Review does not publish it."}
                </div>
                {doc.locked && !reveal ? (
                  <article>Extracted Identity Information · ••••••••</article>
                ) : !section ? (
                  <article>Loading verified content…</article>
                ) : (
                  <>
                    {stats([
                      [
                        "OCR confidence",
                        section.confidence == null
                          ? "—"
                          : section.confidence + "%",
                      ],
                      ["Total pages", result.length],
                      ["Flagged pages", result.filter(flagged).length],
                      ["Current page", index + 1],
                    ])}
                    <div className="pline">
                      <select
                        aria-label="Source"
                        value={index}
                        onChange={(e) => page(+e.target.value)}
                      >
                        {result.map((s, i) => (
                          <option value={i} key={i}>
                            {s.source}
                            {flagged(s) ? " · Check" : ""}
                          </option>
                        ))}
                      </select>
                      <input
                        type="search"
                        placeholder="Search extracted text…"
                        value={search}
                        onChange={(e) => find(e.target.value)}
                      />
                      {(job.ocr || doc.type === "pdf") && (
                        <button onClick={() => void run(false, "OCR")}>
                          Retry OCR
                        </button>
                      )}
                      {job.state === "Review required" && (
                        <button
                          className="accent"
                          onClick={async () => {
                            try {
                              await api("/" + job.id + "/review", "POST");
                              await reload();
                            } catch {
                              fail("Review unavailable.");
                            }
                          }}
                        >
                          Mark all pages as reviewed
                        </button>
                      )}
                    </div>
                    <small>
                      {section.source} · {section.method || method(doc, job)} ·{" "}
                      {section.text.length} characters
                    </small>
                    {section.warnings?.map((w) => (
                      <p key={w} className="info">
                        {w}
                      </p>
                    ))}
                    {section.rows ? (
                      <article className="sheet">
                        <div className="pline">
                          {result.map((s, i) => (
                            <button
                              key={i}
                              className={i === index ? "accent" : ""}
                              onClick={() => page(i)}
                            >
                              {s.source}
                            </button>
                          ))}
                        </div>
                        <small>
                          Static cell values only. Macros and formulas are never
                          executed.
                        </small>
                        <table>
                          <tbody>
                            {section.rows
                              .filter((r) =>
                                r
                                  .join(" ")
                                  .toLowerCase()
                                  .includes(search.toLowerCase()),
                              )
                              .map((r, i) => (
                                <tr key={i}>
                                  {r.map((c, k) => (
                                    <td key={k}>{c}</td>
                                  ))}
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </article>
                    ) : (
                      <>
                        <div className="mobileTabs">
                          {["Original", "Extracted Text", "Details"].map(
                            (s) => (
                              <button
                                key={s}
                                className={s === tab ? "accent" : ""}
                                onClick={() => switchTab(s)}
                              >
                                {s}
                              </button>
                            ),
                          )}
                        </div>
                        <div className="compare">
                          <article
                            className={tab === "Original" ? "selected" : ""}
                          >
                            <h3>Original Document</h3>
                            <Source
                              key={index}
                              doc={doc}
                              index={index}
                              refresh={refresh}
                            />
                          </article>
                          <article
                            className={
                              tab === "Extracted Text" ? "selected" : ""
                            }
                          >
                            <h3>Extracted Text · {section.source}</h3>
                            {!section.warnings &&
                              section.ocr &&
                              (section.confidence ?? 0) < 90 && (
                                <p className="info">
                                  Low confidence. Compare this page with the
                                  original.
                                </p>
                              )}
                            <ExtractedContent
                              text={section.text}
                              search={search}
                            />
                            {section.nativeText && (
                              <details>
                                <summary>Native PDF text</summary>
                                <pre>{section.nativeText}</pre>
                              </details>
                            )}
                            {!!section.regions?.length && (
                              <details>
                                <summary>OCR confidence details</summary>
                                <div className="regions">
                                  {section.regions
                                    .filter((r) =>
                                      r.text
                                        .toLowerCase()
                                        .includes(search.toLowerCase()),
                                    )
                                    .map((r, i) => (
                                      <p
                                        key={i}
                                        className={
                                          r.confidence < 70
                                            ? "uncertain"
                                            : r.confidence < 90
                                              ? "review"
                                              : "high"
                                        }
                                      >
                                        <small>
                                          {r.text.includes("\t")
                                            ? "Table · verify cells"
                                            : "Text block " +
                                              (i + 1) +
                                              " · lowest line confidence " +
                                              r.confidence +
                                              "%"}
                                        </small>
                                        {r.text}
                                      </p>
                                    ))}
                                </div>
                              </details>
                            )}
                          </article>
                          {tab === "Details" && (
                            <article className="selected">
                              {doc.name} · {method(doc, job)} ·{" "}
                              {dateTime(job.started)}
                            </article>
                          )}
                        </div>
                      </>
                    )}
                  </>
                )}
              </>
            ))
          )}
        </>
      )}
    </main>
  );
}
