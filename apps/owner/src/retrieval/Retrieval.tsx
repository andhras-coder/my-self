import { useEffect, useRef, useState } from "react";
import {
  type RecordInfo as Item,
  type Hit,
  type Content,
  type Part,
  type Mode,
  rank,
  modes,
  terms,
} from "./ranking";
import { dateTime } from "../../../shared/resources";
import "./retrieval.css";
type Usage = {
  extraction: number;
  metadata: number;
  index: number;
  total: number;
  limit: number;
};
type Snapshot = { items: Item[]; usage: Usage; spec: string };
type Props = {
  csrf: string;
  refresh: () => void;
  target: { id?: string; source?: string };
  navigate: (page: string) => void;
  knowledge: (id: string) => void;
};
const icon = (s: string) => (
  <i className="material-symbols-outlined" aria-hidden="true">
    {s}
  </i>
);
const size = (bytes: number) =>
  bytes >= 1000000
    ? (bytes / 1000000).toFixed(2) + " MB"
    : (bytes / 1000).toFixed(1) + " KB";
const options = (list: string[]) =>
  list.map((v) => <option key={v}>{v}</option>);
const badge = (s: string) => (
  <span className="rstate" data-state={s}>
    {s}
  </span>
);
const suggestions = [
  "What are my technical skills?",
  "Which projects have I worked on?",
  "What is my educational qualification?",
  "నా విద్యార్హతలు ఏమిటి?",
  "Naa technical skills enti?",
];
declare const __EMBEDDING__: { model: string; dimensions: number };
const { model, dimensions } = __EMBEDDING__;
const config = (
  <details>
    <summary>Advanced settings</summary>
    <p>
      Structure-aware chunks · 300 tokens target · 450 maximum · up to 50 tokens
      overlap
    </p>
    <p>
      {model} · {dimensions} dimensions · 8-bit model · normalized float32
      vectors
    </p>
    <p>
      BM25 + cosine similarity · 15 candidates each · reciprocal rank fusion ·
      up to 5 results
    </p>
  </details>
);
function Highlight({ text, query }: { text: string; query: string }) {
  const words = terms(query);
  return (
    <>
      {text
        .split(/([\p{L}\p{N}\p{M}+#]+)/u)
        .map((s, i) =>
          words.includes(s.toLowerCase()) ? <mark key={i}>{s}</mark> : s,
        )}
    </>
  );
}
export function Retrieval({
  csrf,
  refresh,
  target,
  navigate,
  knowledge,
}: Props) {
  const [snapshot, store] = useState<Snapshot>(),
    [screen, view] = useState(
      target.id || target.source ? "Manage Index" : "Knowledge Base",
    ),
    [error, fail] = useState(""),
    [notice, say] = useState(""),
    [busy, work] = useState(false),
    [progress, report] = useState(""),
    [percent, setPercent] = useState(0),
    [ready, setReady] = useState(false);
  const [query, ask] = useState(""),
    [mode, choose] = useState<Mode>("Hybrid"),
    [results, show] = useState<ReturnType<typeof rank>>(),
    [elapsed, time] = useState(0),
    [hit, inspect] = useState<Hit>(),
    [fromPlay, play] = useState(false);
  const [selected, pick] = useState<string[]>(target.id ? [target.id] : []),
    [filter, select] = useState("All"),
    [name, find] = useState(""),
    [access, restrict] = useState(""),
    [category, cat] = useState(""),
    [source, origin] = useState(target.source || ""),
    [page, turn] = useState(0),
    [after, since] = useState(""),
    [before, until] = useState("");
  const [current, focus] = useState<Item>(),
    [content, read] = useState<Content>(),
    [part, position] = useState(0),
    [modal, confirm] = useState(""),
    [failed, flag] = useState<string[]>([]);
  const worker = useRef<Worker | null>(null),
    abort = useRef<AbortController | null>(null),
    dialog = useRef<HTMLDialogElement>(null);
  const items = snapshot?.items || [],
    usage = snapshot?.usage;
  const indexed = items.filter((i) => i.state === "Indexed"),
    total = indexed.reduce((s, i) => s + i.count, 0),
    coverage = items.length
      ? Math.round((1000 * indexed.length) / items.length) / 10
      : 0;
  const state = (i: Item) => (failed.includes(i.id) ? "Failed" : i.state);
  const allowed = (i: Item) =>
    (!access || i.classification === access) &&
    (!category || i.category === category) &&
    (!source || i.source === source) &&
    (!after || i.updated >= new Date(after + "T00:00").valueOf()) &&
    (!before || i.updated <= new Date(before + "T23:59:59.999").valueOf());
  const visible = items.filter(
    (i) =>
      allowed(i) &&
      (filter === "All" || state(i) === filter) &&
      [i.title, i.origin, i.category]
        .join(" ")
        .toLowerCase()
        .includes(name.toLowerCase()),
  );
  // Group only for display. Access, version checks and vectors stay per item.
  const groups = new Map<string, Item[]>();
  for (const item of visible) {
    const key = item.source || item.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }
  const pages = Array.from(groups.values());
  const pageIndex = Math.min(
    page,
    Math.max(0, Math.ceil(pages.length / 10) - 1),
  );
  const chosen = items.filter(
    (i) => selected.includes(i.id) && i.state !== "Blocked",
  );
  function reset() {
    select("All");
    find("");
    restrict("");
    cat("");
    origin("");
    turn(0);
    since("");
    until("");
  }
  function go(next: string) {
    view(next);
    say("");
    fail("");
    turn(0);
    if (next !== "Evidence") {
      inspect(undefined);
      show(undefined);
    }
    if (next !== "Chunk Preview") read(undefined);
    window.scrollTo(0, 0);
  }
  function cancel() {
    abort.current?.abort();
    worker.current?.terminate();
    worker.current = null;
    setReady(false);
  }
  async function api(path = "", method = "GET", data?: unknown, item?: Item) {
    const headers = new Headers({ "X-CSRF-Token": csrf });
    if (item) headers.set("If-Match", '"' + item.version + '"');
    if (method === "DELETE")
      headers.set("X-Index-Stamp", item?.stamp || "pending");
    if (data) headers.set("Content-Type", "application/json");
    const response = await fetch("/api/v1/owner/index" + path, {
      method,
      headers,
      body: JSON.stringify(data),
      cache: "no-store",
      redirect: "error",
      signal: abort.current?.signal,
    });
    if (response.status === 401) refresh();
    const value = await response.json();
    if (!response.ok) {
      if (item && value.code === "CORRUPT_INDEX")
        flag((old) => [...new Set([...old, item.id])]);
      throw Error(
        value.code === "DERIVED_LIMIT"
          ? "Insufficient derived storage. Remove unused indexes."
          : value.code === "CORRUPT_INDEX"
            ? "Index failed verification. Reindex this item."
            : response.status === 409
              ? "Knowledge or access changed. Refresh before continuing."
              : "Index unavailable. Check the local server and sign in again.",
      );
    }
    return value;
  }
  async function reload() {
    const data: Snapshot = await api();
    store(data);
    return data;
  }
  async function task(fn: () => Promise<void>) {
    if (abort.current) return;
    const control = new AbortController();
    abort.current = control;
    work(true);
    fail("");
    say("");
    report("Validating access…");
    setPercent(0);
    try {
      await fn();
    } catch (e) {
      show(undefined);
      inspect(undefined);
      read(undefined);
      if (control.signal.aborted)
        say("Operation cancelled. Completed items are retained.");
      else fail(e instanceof Error ? e.message : "Operation unavailable.");
      if (!control.signal.aborted)
        try {
          await reload();
        } catch {
          store(undefined);
        }
    } finally {
      abort.current = null;
      work(false);
    }
  }
  function call<T>(
    action: string,
    text = "",
    reuse?: Content["reuse"],
    label = "",
  ): Promise<T> {
    const signal = abort.current!.signal;
    signal.throwIfAborted();
    if (!worker.current)
      worker.current = new Worker("/rag-worker.js", { type: "module" });
    const w = worker.current;
    return new Promise((resolve, reject) => {
      const stop = () => reject(Error("Cancelled"));
      signal.addEventListener("abort", stop, { once: true });
      const finish = () => signal.removeEventListener("abort", stop);
      w.onerror = () => {
        finish();
        w.terminate();
        worker.current = null;
        setReady(false);
        reject(Error("Model could not load on this device."));
      };
      w.onmessage = ({ data }) => {
        if (data.progress) {
          report(label + data.progress);
          return;
        }
        finish();
        if (data.error) {
          setReady(false);
          reject(Error(data.error));
        } else resolve(data.result);
      };
      w.postMessage({ action, text, reuse });
    });
  }
  async function prepare() {
    if ((await call<string>("prepare")) !== snapshot?.spec)
      throw Error("Model revision changed. Reload this page.");
    setReady(true);
  }
  useEffect(() => {
    void task(async () => {
      const s = await reload();
      if (target.id) {
        const i = s.items.find((x) => x.id === target.id);
        if (i) {
          focus(i);
          view("Index Details");
        }
      }
    });
    return cancel;
  }, []);
  useEffect(() => {
    if (modal) dialog.current?.showModal();
    else dialog.current?.close();
  }, [modal]);
  const refs = (list: Item[]) =>
    api("/validate", "POST", {
      refs: list.map(({ id, version, stamp }) => ({ id, version, stamp })),
    });
  async function get(i: Item) {
    const data: Content = await api("/" + i.id, "GET", undefined, i);
    if ((data.stamp ?? null) !== i.stamp)
      throw Error("Index changed. Refresh before continuing.");
    return data;
  }
  function open(i: Item) {
    focus(i);
    go("Index Details");
  }
  function preview(i: Item) {
    void task(async () => {
      const data = await get(i);
      if (!data.parts.length) {
        await prepare();
        data.parts = await call<Part[]>("preview", data.text);
        await get(i);
      }
      focus(i);
      position(0);
      go("Chunk Preview");
      read(data);
    });
  }
  function request(action: string, list: Item[]) {
    pick(list.map((i) => i.id));
    confirm(action);
  }
  async function apply() {
    const action = modal;
    confirm("");
    if (action === "Remove cached model") {
      await call("clear");
      worker.current?.terminate();
      worker.current = null;
      setReady(false);
      say("Local model cache removed.");
      return;
    }
    if (action === "Remove index") {
      for (const i of chosen) await api("/" + i.id, "DELETE", undefined, i);
      await reload();
      pick([]);
      go("Manage Index");
      say("Index removed. Knowledge and originals are unchanged.");
      return;
    }
    go("Preparing Knowledge");
    let done = 0,
      skipped = 0,
      reused = 0,
      generated = 0;
    const failures: string[] = [];
    for (const item of chosen) {
      try {
        const label = "Item " + (done + 1) + " of " + chosen.length + " · ";
        report(label + "Verifying index");
        const data: Content = await api(
          "/" + item.id,
          "GET",
          undefined,
          item,
        ).catch((e) => {
          if (e.message.includes("failed verification"))
            return api("/" + item.id + "/source", "GET", undefined, item);
          throw e;
        });
        if ((data.stamp ?? null) !== item.stamp)
          throw Error("Index changed. Refresh before reindexing.");
        if (action !== "Reindex" && data.parts.length) {
          skipped++;
          flag((old) => old.filter((x) => x !== item.id));
          continue;
        }
        await prepare();
        const { parts, reused: used } = await call<{
          parts: Part[];
          reused: number;
        }>("index", data.text, data.reuse, label);
        report("Verifying and saving encrypted vectors…");
        await api(
          "/" + item.id,
          "POST",
          { spec: snapshot!.spec, stamp: item.stamp, parts },
          item,
        );
        flag((old) => old.filter((x) => x !== item.id));
        generated += parts.length - used;
        reused += used;
      } catch (e) {
        if (abort.current?.signal.aborted) throw e;
        flag((old) => [...new Set([...old, item.id])]);
        const reason = e instanceof Error ? e.message : "Indexing failed.";
        if (!reason.startsWith("Chunk quality:")) throw e;
        failures.push("Item " + (done + 1) + ": " + reason);
      } finally {
        done++;
        setPercent(Math.round((100 * done) / chosen.length));
      }
    }
    await reload();
    pick([]);
    go("Manage Index");
    reset();
    say(
      "Indexed " +
        (done - skipped - failures.length) +
        " · Already current " +
        skipped +
        " · Generated " +
        generated +
        " vectors · Reused " +
        reused +
        " · Failed " +
        failures.length,
    );
    if (failures.length) fail(failures[0]);
  }
  async function verified(list: Item[], purpose: string) {
    const rows: { item: Item; content: Content }[] = [];
    for (let offset = 0; offset < list.length; offset += 4) {
      const batch = list.slice(offset, offset + 4);
      report(purpose + " · " + (offset + batch.length) + " of " + list.length);
      const loaded = await Promise.all(
        batch.map(async (item) => ({ item, content: await get(item) })),
      );
      rows.push(...loaded);
      setPercent(Math.round((100 * rows.length) / list.length));
    }
    return rows;
  }
  async function search() {
    if (!query.trim()) throw Error("Enter a question.");
    show(undefined);
    const list = (await reload()).items.filter(
      (i) => i.state === "Indexed" && allowed(i),
    );
    const start = performance.now();
    let vector: Float32Array | undefined;
    if (
      list.length &&
      (mode !== "Keyword" || screen === "Retrieval Playground")
    ) {
      await prepare();
      vector = await call("query", query.trim());
    }
    const data = await verified(list, "Checking authorized evidence");
    const ranked = rank(data, query, vector);
    await refs(list);
    show(ranked);
    time(Math.round(performance.now() - start));
  }
  function evidence(h: Hit) {
    void task(async () => {
      await refs([h.item]);
      play(screen === "Retrieval Playground");
      inspect(h);
      go("Evidence");
    });
  }
  useEffect(() => {
    if (!hit && !results && !content) return;
    const invalidate = () => {
      if (document.hidden) {
        show(undefined);
        read(undefined);
        inspect(undefined);
        if (hit || content) view("Knowledge Base");
      }
    };
    document.addEventListener("visibilitychange", invalidate);
    return () => document.removeEventListener("visibilitychange", invalidate);
  }, [hit, results, content]);
  const filters = (
    <>
      <select
        aria-label="Classification"
        value={access}
        onChange={(e) => restrict(e.target.value)}
      >
        <option value="">All access</option>
        {options(["Private", "Restricted", "Public"])}
      </select>
      <select
        aria-label="Category"
        value={category}
        onChange={(e) => cat(e.target.value)}
      >
        <option value="">All categories</option>
        {options([...new Set(items.map((i) => i.category))])}
      </select>
      <select
        aria-label="Source"
        value={source}
        onChange={(e) => origin(e.target.value)}
      >
        <option value="">All sources</option>
        {Array.from(
          new Map(
            items.filter((i) => i.source).map((i) => [i.source, i.origin]),
          ),
        ).map(([id, title]) => (
          <option key={id} value={id}>
            {title}
          </option>
        ))}
      </select>
    </>
  );
  function link(label: string, style = "") {
    return (
      <button
        disabled={busy}
        className={style}
        onClick={() => {
          reset();
          go(label);
        }}
      >
        {label}
      </button>
    );
  }
  function cards(pairs: (string | number)[][]) {
    return (
      <div className="rstats">
        {pairs.map(([label, n]) => (
          <article key={label}>
            <small>{label}</small>
            <strong>{n}</strong>
          </article>
        ))}
      </div>
    );
  }
  const home = screen === "Knowledge Base",
    manage = screen === "Manage Index",
    choosing = screen === "Index Knowledge",
    compare = screen === "Retrieval Playground",
    piece = content?.parts[part];
  const stats = cards([
    ["Total Knowledge Items", items.length],
    ["Indexed Items", indexed.length],
    ["Not Indexed", items.filter((i) => i.state === "Not indexed").length],
    [
      "Needs Attention",
      items.filter((i) =>
        ["Failed", "Reindex required", "Blocked"].includes(state(i)),
      ).length,
    ],
    ["Total Chunks", total],
  ]);
  const list = (rows: Item[], grouped = false) => (
    <article className="rlist">
      {!rows.length && (
        <div>
          {items.length ? (
            <>
              No matching items. <button onClick={reset}>Clear filters</button>
            </>
          ) : (
            <>
              Save a knowledge item in Knowledge before indexing.{" "}
              <button onClick={() => navigate("Knowledge")}>
                Open Knowledge
              </button>
            </>
          )}
        </div>
      )}
      {rows.map((i, index) => (
        <div key={i.id} className="rrow">
          {!home && (
            <input
              aria-label={
                i.locked
                  ? "Select protected entry " + (index + 1)
                  : "Select " + i.title
              }
              type="checkbox"
              disabled={i.state === "Blocked"}
              checked={selected.includes(i.id)}
              onChange={() =>
                pick(
                  selected.includes(i.id)
                    ? selected.filter((x) => x !== i.id)
                    : [...selected, i.id],
                )
              }
            />
          )}
          <div>
            <b>
              {grouped && "Entry " + (index + 1) + " · "}
              {i.locked ? "Protected knowledge" : i.title}
            </b>
            {i.reference && <small>{i.reference}</small>}
            <small>
              {i.origin || "Manual"} · v{i.revision} · {i.category}
            </small>
          </div>
          {badge(i.classification)}
          <span>
            {i.stamp
              ? i.count + (i.count === 1 ? " chunk" : " chunks")
              : "No saved chunks"}
          </span>
          {badge(state(i))}
          <small>{i.indexed ? dateTime(i.indexed) : "—"}</small>
          <button onClick={() => open(i)}>View Details</button>
        </div>
      ))}
    </article>
  );
  function resultCards(m: Mode) {
    return (
      <section>
        {compare && <h2>{m}</h2>}
        {results &&
          (!results[m].length ? (
            <article>
              No relevant information found. Try another question or check the
              index.
            </article>
          ) : (
            results[m].map((h, i) => (
              <article key={h.item.id + "-" + h.index}>
                <div className="rline">
                  <h3>
                    {i + 1}. {h.item.title}
                  </h3>
                  {badge(h.item.classification)}
                </div>
                <p style={{ whiteSpace: "pre-wrap" }}>
                  <Highlight text={h.text} query={query} />
                </p>
                <small>
                  {h.item.origin || "Manual"}
                  {h.item.reference && " \u00b7 " + h.item.reference} · v
                  {h.item.revision} ·{" "}
                  {h.bmRank && h.vectorRank
                    ? "Keyword + Semantic"
                    : h.bmRank
                      ? "Keyword"
                      : h.semantic < 0.8
                        ? "Weak semantic match, verify source"
                        : "Semantic"}
                </small>
                <details>
                  <summary>Technical ranking</summary>BM25 rank{" "}
                  {h.bmRank || "—"} · Semantic rank {h.vectorRank || "—"} ·
                  Cosine {h.vectorRank ? h.semantic.toFixed(3) : "—"} · RRF{" "}
                  {h.fusion.toFixed(4)}
                </details>
                <button onClick={() => evidence(h)}>View Evidence</button>
              </article>
            ))
          ))}
      </section>
    );
  }
  return (
    <main className={"rag " + (compare ? "playground" : "")}>
      {!home && (
        <button
          className="rback"
          disabled={busy}
          onClick={() => {
            reset();
            go("Knowledge Base");
            void task(async () => {
              await reload();
            });
          }}
        >
          ← Back to Knowledge Base
        </button>
      )}
      <div className="rline">
        <div>
          <h1>{screen}</h1>
          {home && <p>Organize, index and retrieve your knowledge securely.</p>}
        </div>
        {home && (
          <div className="rline">
            {link("Manage Index")}
            {link("Index Knowledge")}
            {link("Search Knowledge", "primary")}
          </div>
        )}
      </div>
      {error && (
        <div role="alert">
          {error}
          <button
            onClick={() => {
              go("Knowledge Base");
              void task(async () => {
                await reload();
              });
            }}
          >
            Refresh
          </button>
        </div>
      )}
      {notice && <div role="status">{notice}</div>}
      {busy && (
        <article role="status">
          <strong>{progress}</strong>
          <progress max={100} value={percent || undefined} />
          <small>Keep this tab open during local processing.</small>
          <button onClick={cancel}>Cancel</button>
        </article>
      )}
      {snapshot && (
        <fieldset disabled={busy}>
          {home ? (
            <>
              {stats}
              <div className="rinfo">
                {icon("shield_lock")} Local processing · Indexing never changes
                sharing permissions.
              </div>
              <div className="rcols">
                <article>
                  <h2>Indexing Health</h2>
                  <strong>{coverage}%</strong>
                  <progress value={coverage} max={100} />
                  {link("Index Health")}
                </article>
                <article>
                  <h2>Knowledge Storage</h2>
                  <strong>{size(usage!.total)} / 40 MB</strong>
                  <small>Encrypted index · {size(usage!.index)}</small>
                  {link("Storage")}
                </article>
                <article>
                  <h2>Embedding Model</h2>
                  <b>{model}</b>
                  <small>
                    {ready ? "Ready" : "Not loaded"} · Local device ·{" "}
                    {dimensions}
                    dimensions
                  </small>
                  {link("Embedding Model")}
                </article>
              </div>
              <div className="rline">
                <h2>Recent Indexing Activity</h2>
                {link("Retrieval Playground")}
                {link("Access & Privacy")}
              </div>
              {items.length ? (
                list(
                  [...items]
                    .sort((a, b) => (b.indexed || 0) - (a.indexed || 0))
                    .slice(0, 6),
                )
              ) : (
                <article>
                  <h2>Your knowledge base is ready</h2>
                  <button onClick={() => navigate("Knowledge")}>
                    Open Knowledge
                  </button>
                </article>
              )}
            </>
          ) : manage || choosing ? (
            <>
              <div className="rline" onChange={() => turn(0)}>
                <input
                  placeholder="Search knowledge…"
                  value={name}
                  onChange={(e) => find(e.target.value)}
                />
                {filters}
                <select
                  aria-label="Status"
                  value={filter}
                  onChange={(e) => select(e.target.value)}
                >
                  {options([
                    "All",
                    "Indexed",
                    "Not indexed",
                    "Reindex required",
                    "Failed",
                    "Blocked",
                  ])}
                </select>
              </div>
              <div className="rline">
                <button
                  onClick={() =>
                    pick(
                      visible
                        .filter((i) => i.state !== "Blocked")
                        .map((i) => i.id),
                    )
                  }
                >
                  Select eligible
                </button>
                <button
                  onClick={() =>
                    pick(
                      visible
                        .filter(
                          (i) =>
                            i.state !== "Blocked" && state(i) !== "Indexed",
                        )
                        .map((i) => i.id),
                    )
                  }
                >
                  Select pending updates
                </button>
                <button onClick={() => pick([])}>Clear selection</button>
              </div>
              <small>
                Each saved knowledge entry is split separately. View Details →
                View Chunks previews the split before indexing.
              </small>
              {!pages.length && list([])}
              {pages.slice(pageIndex * 10, pageIndex * 10 + 10).map((rows) => {
                const first = rows[0];
                if (!first.source)
                  return <div key={first.id}>{list(rows)}</div>;
                const eligible = rows
                  .filter((i) => i.state !== "Blocked")
                  .map((i) => i.id);
                const picked = eligible.filter((id) =>
                  selected.includes(id),
                ).length;
                const all = picked === eligible.length;
                return (
                  <article key={first.source}>
                    <div className="rline">
                      <div>
                        <b>{first.origin || "Source document"}</b>
                        <small>
                          {rows.length} matching{" "}
                          {rows.length === 1 ? "entry" : "entries"} ·{" "}
                          {rows.filter((i) => i.stamp).length} indexed ·{" "}
                          {rows.reduce(
                            (sum, i) => sum + (i.stamp ? i.count : 0),
                            0,
                          )}{" "}
                          saved chunks · {picked} selected
                        </small>
                      </div>
                      <button
                        disabled={!eligible.length}
                        onClick={() =>
                          pick(
                            all
                              ? selected.filter((id) => !eligible.includes(id))
                              : [...new Set([...selected, ...eligible])],
                          )
                        }
                      >
                        {all && eligible.length
                          ? "Deselect entries"
                          : "Select matching entries"}
                      </button>
                    </div>
                    <details>
                      <summary>View entries</summary>
                      {list(rows, true)}
                    </details>
                  </article>
                );
              })}
              <div className="rline">
                <button
                  disabled={!pageIndex}
                  onClick={() => turn(pageIndex - 1)}
                >
                  Previous
                </button>
                {visible.length} items
                <button
                  disabled={(pageIndex + 1) * 10 >= pages.length}
                  onClick={() => turn(pageIndex + 1)}
                >
                  Next
                </button>
              </div>
              {config}
              <div className="rline rail">
                {chosen.length} selected
                <button
                  disabled={!chosen.length}
                  className="primary"
                  onClick={() => request("Start indexing", chosen)}
                >
                  Start Indexing
                </button>
                <button
                  disabled={!chosen.some((i) => i.bytes)}
                  onClick={() =>
                    request(
                      "Remove index",
                      chosen.filter((i) => i.bytes),
                    )
                  }
                >
                  Remove Selected
                </button>
              </div>
            </>
          ) : screen === "Embedding Model" ? (
            <>
              <div className="rinfo">
                Your documents and questions stay on your device during
                embedding. No external AI calls.
              </div>
              <div className="rcols">
                <article>
                  <h2>{model}</h2>
                  <p>
                    ONNX · 8-bit · {dimensions} dimensions · English and Telugu
                  </p>
                  <p>118 MB model + 17 MB tokenizer</p>
                  <p>{ready ? "Ready" : "Not loaded"}</p>
                  <button className="primary" onClick={() => task(prepare)}>
                    Download and Prepare Model
                  </button>
                  <button onClick={() => confirm("Remove cached model")}>
                    Remove Cached Model
                  </button>
                </article>
                <article>
                  <h2>Device Readiness</h2>
                  <p>
                    WebAssembly ·{" "}
                    {typeof WebAssembly === "object"
                      ? "Supported"
                      : "Unavailable"}
                  </p>
                  <p>
                    WebGPU · {"gpu" in navigator ? "Detected" : "Unavailable"}{" "}
                    (optional)
                  </p>
                  <p>
                    Browser cache ·{" "}
                    {"caches" in window ? "Available" : "Unavailable"}
                  </p>
                  <button
                    onClick={() =>
                      task(async () => {
                        const s = await navigator.storage.estimate();
                        say(
                          s.quota
                            ? size(s.quota - (s.usage || 0)) +
                                " estimated browser storage available"
                            : "Estimate unavailable",
                        );
                      })
                    }
                  >
                    Check Compatibility
                  </button>
                </article>
                <article>
                  <h2>Local processing</h2>
                  <p>CPU via WASM · ₹0 per request</p>
                  <p>
                    Files are verified against a pinned revision before loading.
                    No remote fallback.
                  </p>
                </article>
              </div>
              {config}
            </>
          ) : screen === "Search Knowledge" || compare ? (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void task(search);
                }}
                onChange={() => show(undefined)}
              >
                <div className="rline">
                  <input
                    type="search"
                    required
                    maxLength={1000}
                    placeholder="Ask a question or search your knowledge…"
                    value={query}
                    onChange={(e) => ask(e.target.value)}
                  />
                  <button className="primary">
                    {compare ? "Run Comparison" : "Search"}
                  </button>
                </div>
                {!compare && (
                  <div className="rline">
                    {modes.map((m) => (
                      <button
                        type="button"
                        aria-pressed={mode === m}
                        key={m}
                        onClick={() => {
                          choose(m);
                          show(undefined);
                        }}
                      >
                        {m}
                        {m === "Hybrid" ? " · Recommended" : ""}
                      </button>
                    ))}
                  </div>
                )}
                <details>
                  <summary>Advanced Search &amp; Filters</summary>
                  <div className="rline">
                    {filters}
                    <label>
                      From
                      <input
                        type="date"
                        value={after}
                        onChange={(e) => since(e.target.value)}
                      />
                    </label>
                    <label>
                      To
                      <input
                        type="date"
                        value={before}
                        onChange={(e) => until(e.target.value)}
                      />
                    </label>
                  </div>
                </details>
              </form>
              <div className="rinfo">
                Only current, authorized knowledge is searched. Results are
                excerpts. AI answers are handled separately.
              </div>
              {!indexed.length ? (
                <article>Nothing indexed yet.{link("Index Knowledge")}</article>
              ) : results ? (
                <>
                  <h2>
                    {compare
                      ? "Comparison"
                      : results[mode].length + " ranked excerpts"}{" "}
                    · {elapsed} ms
                  </h2>
                  {compare ? (
                    <div className="rcols">
                      {modes.map((m) => (
                        <div key={m}>{resultCards(m)}</div>
                      ))}
                    </div>
                  ) : (
                    resultCards(mode)
                  )}
                </>
              ) : (
                <>
                  <h2>Suggestions</h2>
                  <div className="suggest">
                    {suggestions.map((s) => (
                      <button key={s} onClick={() => ask(s)}>
                        {s}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {config}
            </>
          ) : screen === "Evidence" && hit ? (
            <>
              <h2>{query}</h2>
              <div className="rsplit">
                <article>
                  <h2>{hit.item.title}</h2>
                  {badge(hit.item.classification)}
                  <pre>{hit.text}</pre>
                  <small>
                    {hit.item.origin || "Manual"}
                    {hit.item.reference && " \u00b7 " + hit.item.reference}
                  </small>
                </article>
                <article>
                  <h2>Retrieval details</h2>Chunk {hit.index + 1} · {hit.tokens}{" "}
                  tokens · Version {hit.item.revision}
                  <p>
                    {hit.kind} · Characters {hit.start + 1}–{hit.end}
                    {hit.item.sourceRevision &&
                      " · Document revision " + hit.item.sourceRevision}
                  </p>
                  <p>
                    Keyword rank {hit.bmRank || "—"} · Semantic rank{" "}
                    {hit.vectorRank || "—"}
                  </p>
                  <button onClick={() => knowledge(hit.item.id)}>
                    View Knowledge &amp; Source
                  </button>
                  <button
                    onClick={() =>
                      view(
                        fromPlay ? "Retrieval Playground" : "Search Knowledge",
                      )
                    }
                  >
                    Back to Results
                  </button>
                </article>
              </div>
            </>
          ) : screen === "Storage" ? (
            <>
              {cards([
                ["Derived data", size(usage!.total)],
                ["Extraction", size(usage!.extraction)],
                ["Knowledge", size(usage!.metadata)],
                ["Index", size(usage!.index)],
                ["Remaining", size(Math.max(0, usage!.limit - usage!.total))],
              ])}
              <progress value={usage!.total} max={usage!.limit} />
              <article>
                The device model cache is separate from the shared 40 MB budget.
                <button onClick={() => navigate("Resources")}>
                  View Resource Usage
                </button>
                {link("Embedding Model")}
              </article>
            </>
          ) : screen === "Index Health" ? (
            <>
              {stats}
              <div className="rline">
                <button
                  onClick={() =>
                    task(async () => {
                      const active = (await reload()).items.filter(
                        (i) => i.state === "Indexed",
                      );
                      const rows = await verified(
                        active,
                        "Verifying encrypted indexes",
                      );
                      await refs(active);
                      flag((old) =>
                        old.filter((id) => !active.some((i) => i.id === id)),
                      );
                      say(
                        "Verified " +
                          active.length +
                          " active indexes and " +
                          rows.reduce((n, r) => n + r.content.parts.length, 0) +
                          " vectors.",
                      );
                    })
                  }
                >
                  Verify Index Consistency
                </button>
                {link("Manage Index")}
              </div>
              {list(items.filter((i) => state(i) !== "Indexed"))}
            </>
          ) : screen === "Access & Privacy" ? (
            <>
              <div className="rcols">
                {[
                  "Private · Owner-only local retrieval",
                  "Restricted · A separate current grant is required for visitors",
                  "Public · Only explicitly approved facts are eligible",
                ].map((s) => (
                  <article key={s}>{s}</article>
                ))}
              </div>
              <div className="rinfo">
                Protected identity information stays private. Owner vectors are
                never published. Every search checks versions before showing
                evidence.
              </div>
            </>
          ) : screen === "Index Details" && current ? (
            <>
              <div className="rline">
                <h2>{current.title}</h2>
                {badge(state(current))}
                {badge(current.classification)}
              </div>
              <article>
                <p>
                  Version {current.revision} · {current.count} chunks ·{" "}
                  {size(current.bytes)} encrypted
                </p>
                <p>
                  {current.origin || "Manual knowledge"}
                  {current.reference && " \u00b7 " + current.reference}
                </p>
                {current.reusable && (
                  <p>
                    Unchanged passages can reuse saved embeddings. Search
                    resumes after indexing.
                  </p>
                )}
                {config}
                <details>
                  <summary>Model information</summary>
                  {snapshot.spec}
                </details>
                {current.state === "Blocked" ? (
                  <p>
                    Source changed. Review the latest extraction before
                    indexing.
                  </p>
                ) : (
                  <div className="rline">
                    <button onClick={() => preview(current)}>
                      View Chunks
                    </button>
                    <button
                      className="primary"
                      onClick={() =>
                        request(current.stamp ? "Reindex" : "Start indexing", [
                          current,
                        ])
                      }
                    >
                      {current.stamp ? "Reindex" : "Index Knowledge"}
                    </button>
                    {!!current.bytes && (
                      <>
                        {current.stamp && (
                          <button
                            onClick={() =>
                              task(async () => {
                                await get(current);
                                say("Verified current index.");
                              })
                            }
                          >
                            Verify Index
                          </button>
                        )}
                        <button
                          onClick={() => request("Remove index", [current])}
                        >
                          Remove Index
                        </button>
                      </>
                    )}
                  </div>
                )}
                <button onClick={() => knowledge(current.id)}>
                  View Knowledge
                </button>
              </article>
            </>
          ) : screen === "Chunk Preview" && current && content && piece ? (
            <>
              <h2>{current.locked ? "Protected knowledge" : current.title}</h2>
              <p>
                {current.reference} ·{" "}
                {content.stamp
                  ? "Saved index"
                  : "Preview only, no vectors saved"}{" "}
                · Chunk {part + 1} of {content.parts.length} · {piece.tokens}{" "}
                tokens · {piece.kind} · {piece.overlap} overlap tokens
              </p>
              <small>
                {content.parts.length === 1
                  ? "Source coverage checked. This entry fits in one chunk."
                  : "Yellow marks new text. Blue marks shared context. Tables and new sections start without overlap."}
              </small>
              <div className="rsplit">
                <article>
                  <h2>Normalized source text</h2>
                  <small>
                    Full coverage verified · Characters {piece.start + 1}–
                    {piece.end} of {content.text.length}
                  </small>
                  {piece.prefix && <pre>Repeated context · {piece.prefix}</pre>}
                  <p style={{ whiteSpace: "pre-wrap" }}>
                    {content.text.slice(0, piece.start)}
                    {part > 0 && (
                      <mark style={{ background: "#bde3ff" }}>
                        {content.text.slice(
                          piece.start,
                          content.parts[part - 1].end,
                        )}
                      </mark>
                    )}
                    <mark>
                      {content.text.slice(
                        part ? content.parts[part - 1].end : piece.start,
                        piece.end,
                      )}
                    </mark>
                    {content.text.slice(piece.end)}
                  </p>
                </article>
                <article>
                  <h2>Chunks</h2>
                  {content.parts.map((p, i) => (
                    <button
                      key={i}
                      aria-pressed={part === i}
                      onClick={() => position(i)}
                    >
                      {p.kind} · Chunk {i + 1} · {p.tokens} tokens ·{" "}
                      {content.text.slice(
                        p.start,
                        Math.min(p.end, p.start + 70),
                      )}
                    </button>
                  ))}
                  <button
                    className="primary"
                    onClick={() => request("Start indexing", [current])}
                  >
                    Start Indexing
                  </button>
                </article>
              </div>
            </>
          ) : (
            !busy && (
              <button onClick={() => go("Manage Index")}>
                Return to Index
              </button>
            )
          )}
        </fieldset>
      )}
      <dialog ref={dialog} onCancel={() => confirm("")}>
        <h2>{modal}?</h2>
        <p>
          {modal === "Remove cached model"
            ? "Your knowledge and stored embeddings remain. Semantic retrieval will need to prepare the model again."
            : modal === "Remove index"
              ? "Remove " +
                chosen.length +
                " indexes from search? Your originals and knowledge remain unchanged."
              : modal === "Reindex"
                ? "Rebuild this entry with fresh embeddings? The existing index stays active until verification succeeds."
                : "Prepare " +
                  chosen.length +
                  " items locally? Verified current entries are skipped. Changed entries reuse matching passages."}
        </p>
        <div className="rline">
          <button onClick={() => confirm("")}>Cancel</button>
          <button className="primary" onClick={() => task(apply)}>
            Confirm
          </button>
        </div>
      </dialog>
    </main>
  );
}
