import { useEffect, useRef, useState } from "react";
import { dateTime, sha256 } from "../../../shared/resources";
import type { Doc } from "../vault/Vault";
import type { Job } from "../processing/Processing";
import type { Section } from "../processing/extract";
import "./knowledge.css";
import { excerptsFor, documentPlan } from "./preprocess";

export type Entry = {
  fact?: string;
  id: string;
  version?: string;
  page?: number;
  excerpt?: string;
};
type Fact = {
  id: string;
  version: string;
  revision: number;
  title: string;
  text: string;
  tags: string;
  category: string;
  classification: string;
  event: string;
  updated: number;
  source?: string;
  sourceVersion?: string;
  sourceRevision?: number;
  job?: string;
  reference?: string;
  page?: number;
  excerpt?: string;
  locked?: boolean;
  stale?: boolean;
};
const blank: Fact = {
  id: "",
  version: "",
  revision: 0,
  title: "",
  text: "",
  tags: "",
  category: "Professional",
  classification: "Private",
  event: "",
  updated: 0,
};
const categories = [
  "Personal",
  "Professional",
  "Education",
  "Technical Skills",
  "Employment",
  "Projects",
  "Certifications",
  "Financial",
  "Contact Information",
  "Other",
];
const classes = ["Private", "Restricted", "Public"];
const icon = (name: string) => (
  <i aria-hidden="true" className="material-symbols-outlined">
    {name}
  </i>
);
const badge = (name: string) => (
  <span className="kb" data-access={name}>
    {icon(
      name === "Public" ? "public" : name === "Restricted" ? "shield" : "lock",
    )}
    {name}
  </span>
);
const status = (k: Fact) =>
  k.stale
    ? "Source changed"
    : k.locked
      ? "Permanently private"
      : k.event === "Withdrawn"
        ? "Withdrawn"
        : k.classification === "Public"
          ? "Approved"
          : k.classification === "Private"
            ? "Owner only"
            : "Authorized only";
const options = (list: string[]) =>
  list.map((v) => <option key={v}>{v}</option>);
type Props = {
  openIndex: (id: string) => void;
  csrf: string;
  refresh: () => void;
  entry?: Entry;
  go: (name: string) => void;
  process: (id: string) => void;
};
export function Knowledge({
  csrf,
  refresh,
  entry,
  go,
  process,
  openIndex,
}: Props) {
  const [indexes, setIndexes] = useState<
    import("../retrieval/ranking").RecordInfo[]
  >([]);
  function indexStatus(k: Fact) {
    const r = indexes.find((i) => i.id === k.id && i.version === k.version);
    return (
      <button onClick={() => openIndex(k.id)}>
        {r?.state ?? "View index"}
        {r?.count ? " · " + r.count + " chunks" : ""}
      </button>
    );
  }
  const [items, store] = useState<Fact[]>([]),
    [docs, files] = useState<Doc[]>([]),
    [jobs, runs] = useState<Job[]>([]),
    [busy, wait] = useState(false),
    [loading, load] = useState(true),
    [error, fail] = useState(""),
    [notice, say] = useState("");
  const [screen, view] = useState("home"),
    [tab, filter] = useState("All Knowledge"),
    [q, search] = useState(""),
    [category, cat] = useState(""),
    [source, from] = useState(entry?.id || ""),
    [access, limit] = useState(""),
    [sort, order] = useState("Recently updated"),
    [grid, toggle] = useState(false),
    [page, turn] = useState(0);
  const [item, focus] = useState(blank),
    [vis, choose] = useState("Private"),
    [revealed, reveal] = useState(false),
    [dirty, change] = useState(false),
    [history, versions] = useState<Fact[]>([]),
    [previous, compare] = useState(1);
  const [selected, pick] = useState<Fact[]>([]),
    [tokens, tokenize] = useState<string[]>([]),
    [confirmed, confirmApproval] = useState(false),
    [previewing, preview] = useState(false);
  const [job, select] = useState<Job>(),
    [sections, content] = useState<Section[]>([]),
    [idx, index] = useState(0),
    [excerpts, mark] = useState<string[]>([]),
    [mobile, segment] = useState("Knowledge");
  const area = useRef<HTMLTextAreaElement>(null);
  const title = (id?: string) =>
    !id
      ? "Manual"
      : docs.find((d) => d.id === id)?.title || "Unavailable source";
  const findJob = (id: string) => jobs.find((j) => j.document === id);
  const queue = docs.filter((d) => {
    const j = findJob(d.id);
    return (
      j &&
      !j.knowledgeReviewed &&
      ["Completed", "Review required"].includes(j.state)
    );
  });
  const reset = () => {
    filter("All Knowledge");
    search("");
    cat("");
    from("");
    limit("");
    turn(0);
  };
  function navigate(next: string) {
    view(next);
    fail("");
    say("");
    reveal(false);
    confirmApproval(false);
    preview(false);
    change(false);
    window.scrollTo(0, 0);
  }
  function home() {
    if (dirty && !confirm("Discard unsaved changes?")) return;
    reset();
    navigate("home");
    pick([]);
    void run(() => reload());
  }
  async function api(
    path: string,
    method = "GET",
    body?: unknown,
    version?: string,
  ) {
    const headers = new Headers({ "X-CSRF-Token": csrf });
    if (body) headers.set("Content-Type", "application/json");
    if (version) headers.set("If-Match", '"' + version + '"');
    const r = await fetch("/api/v1/owner/" + path, {
      method,
      body: JSON.stringify(body),
      headers,
      cache: "no-store",
      redirect: "error",
    });
    if (r.status === 401) refresh();
    if (!r.ok) {
      const code = (await r.json()).code;
      throw Error(
        code === "SENSITIVE_CONTENT"
          ? "sensitive"
          : code === "DERIVED_LIMIT"
            ? "Derived storage is full. Remove unused indexes."
            : code === "ITEM_LIMIT"
              ? "Knowledge capacity reached."
              : r.status === 409
                ? "This content changed or the approval expired. Reopen the latest version."
                : r.status === 400
                  ? "Check the fields and shorten the excerpt."
                  : "Knowledge unavailable. Refresh and try again.",
      );
    }
    return r.headers.get("Content-Type")?.startsWith("application/octet-stream")
      ? r.arrayBuffer()
      : r.json();
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    wait(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Knowledge unavailable.";
      if (message === "sensitive") {
        navigate("sensitive");
      } else fail(message);
    } finally {
      wait(false);
      load(false);
    }
  }
  async function reload(first = false) {
    const [a, b, c] = await Promise.all([
      api("knowledge"),
      api("documents"),
      api("processing/jobs"),
    ]);
    store(a.items);
    setIndexes((await api("index").catch(() => null))?.items ?? []);
    if (first && entry?.fact) {
      const k = a.items.find((f: Fact) => f.id === entry.fact);
      if (k) details(k);
    }
    files(b);
    runs(c.items);
    if (first && entry?.version) {
      const j = c.items.find((x: Job) => x.document === entry.id);
      const d = b.find((x: Doc) => x.id === entry.id);
      if (!d || !j || entry.version !== d.version || j.state !== "Completed")
        throw Error("Source changed. Review the latest document.");
      await review(j, entry);
    }
  }
  useEffect(() => {
    void run(() => reload(true));
  }, []);
  async function review(j: Job, e?: Entry) {
    const parts = [];
    for (let i = 0; i < j.bytes; i += 262144)
      parts.push(
        await api("processing/jobs/" + j.id + "/text-chunks/" + parts.length),
      );
    const data = await new Blob(parts).arrayBuffer();
    if ((await sha256(data)) !== j.sha256)
      throw Error("Unable to verify extraction.");
    const list: Section[] = JSON.parse(new TextDecoder().decode(data));
    const n = e?.page ?? 0;
    if (!list[n]) throw Error("Page unavailable.");
    select(j);
    content(list);
    index(n);
    mark(e?.excerpt && list[n].text.includes(e.excerpt) ? [e.excerpt] : []);
    segment("Knowledge");
    navigate("review");
  }
  function edit(k = blank) {
    focus(k);
    choose(k.classification === "Public" ? "Private" : k.classification);
    navigate("edit");
  }
  function details(k: Fact, next = "details") {
    focus(k);
    choose("Private");
    navigate(next);
  }
  async function approval(list: Fact[]) {
    const ids = [];
    for (const k of list) {
      focus(k);
      const result = await api(
        "knowledge/" + k.id + "/approvals",
        "POST",
        {},
        k.version,
      );
      if (
        result.version !== k.version ||
        result.title !== k.title ||
        result.text !== k.text
      )
        throw Error("The content changed. Review it again.");
      ids.push(result.approval);
    }
    tokenize(ids);
    pick(list);
    navigate("approval");
  }
  async function saved(message: string) {
    await reload();
    reset();
    pick([]);
    navigate("home");
    say(message);
  }
  async function save() {
    const payload = {
      title: item.title,
      text: item.text,
      category: item.category,
      tags: item.tags,
      classification: vis === "Restricted" ? vis : "Private",
      source: item.source,
      sourceVersion: item.sourceVersion,
      sourceRevision: item.sourceRevision,
      job: item.job,
      page: item.page,
      excerpt: item.excerpt,
    };
    const next = await api(
      item.id ? "knowledge/" + item.id + "/versions" : "knowledge",
      "POST",
      payload,
      item.version,
    );
    focus(next);
    await reload();
    if (vis === "Public") await approval([next]);
    else {
      reset();
      navigate("home");
      say("Knowledge saved as " + vis + ".");
    }
  }
  const sourceDoc = docs.find((d) => d.id === job?.document);
  const sourceText = sections[idx]?.text || "";
  const draft = (text: string): Fact => ({
    ...blank,
    title: text.split("\n")[0].slice(0, 80),
    text,
    excerpt: text,
    locked: sourceDoc?.locked,
    job: job?.id,
    page: idx,
    source: sourceDoc?.id,
    sourceVersion: sourceDoc?.version,
    sourceRevision: sourceDoc?.revision,
  });
  async function keep(publish: boolean) {
    const created: Fact[] = [];
    for (const s of excerpts) {
      const k = await api("knowledge", "POST", draft(s));
      created.push(k);
      mark((old) => old.filter((t) => t !== s));
    }
    await reload();
    if (publish) await approval(created);
    else say("Selected excerpts saved privately.");
  }
  const candidates = Array.from(
    new Set([...excerpts, ...excerptsFor(sourceText)]),
  );
  const rows = items
    .filter(
      (k) =>
        (tab === "All Knowledge" ||
          tab === k.classification ||
          (tab === "Withdrawn" && k.event === "Withdrawn")) &&
        (!source ||
          source === k.source ||
          (source === "manual" && !k.source)) &&
        (!category || category === k.category) &&
        (!access || access === k.classification) &&
        [k.title, k.text, k.category, k.tags, title(k.source)]
          .join(" ")
          .toLowerCase()
          .includes(q.toLowerCase()),
    )
    .sort((a, b) =>
      sort === "Title" ? a.title.localeCompare(b.title) : b.updated - a.updated,
    );
  const back = (
    <button className="link" onClick={home}>
      ← Back to Knowledge
    </button>
  );
  const group = (names: string[], fn: (v: string) => void, current: string) => (
    <div className="ktabs">
      {names.map((n) => (
        <button key={n} aria-pressed={current === n} onClick={() => fn(n)}>
          {n}
        </button>
      ))}
    </div>
  );
  const accessOptions = (names: string[]) => (
    <div className="koptions">
      {names.map((n) => (
        <label key={n}>
          <input
            type="radio"
            name="access"
            checked={vis === n}
            onChange={() => {
              choose(n);
              change(true);
            }}
          />
          {badge(n)}
          <small>
            {n === "Private"
              ? "Only you can access this information."
              : n === "Restricted"
                ? "Requires a separate sharing grant."
                : "Requires exact content approval."}
          </small>
        </label>
      ))}
    </div>
  );
  const buttons = (k: Fact) => (
    <div className="kline">
      <button onClick={() => details(k)}>View Details</button>
      {k.classification === "Public" ? (
        <button className="danger" onClick={() => details(k, "withdraw")}>
          Withdraw
        </button>
      ) : (
        !k.stale && <button onClick={() => edit(k)}>Edit</button>
      )}
    </div>
  );
  const sourceButton = (k: Fact) =>
    k.source && <button onClick={() => process(k.source!)}>View Source</button>;
  const isPublic = tab === "Public";
  return (
    <main className="knowledge">
      {error && (
        <div role="alert">
          {error}
          <button onClick={home}>Reload</button>
        </div>
      )}
      {notice && <div role="status">{notice}</div>}
      {loading ? (
        <article>Loading knowledge…</article>
      ) : (
        <fieldset disabled={busy}>
          {screen !== "home" && back}
          {screen === "home" ? (
            <>
              <div className="kline">
                <div>
                  <h1>{isPublic ? "Published Knowledge" : "Knowledge"}</h1>
                  <p>
                    Review, organize and control what your AI assistant knows
                    and is allowed to share.
                  </p>
                </div>
                <div className="kline">
                  {isPublic ? (
                    <button
                      disabled={
                        !items.some((k) => k.classification === "Public")
                      }
                      onClick={() => {
                        pick(
                          items.filter((k) => k.classification === "Public"),
                        );
                        navigate("published");
                      }}
                    >
                      Open Public Preview
                    </button>
                  ) : (
                    <button onClick={() => navigate("pending")}>
                      {icon("rate_review")} Review Pending
                    </button>
                  )}
                  <button
                    className="primary"
                    aria-label="Add Knowledge"
                    onClick={() => edit()}
                  >
                    ＋ Add Knowledge
                  </button>
                </div>
              </div>
              <div className="kstats">
                {["Total Knowledge Items", ...classes, "Pending Review"].map(
                  (n, i) => (
                    <button
                      key={n}
                      onClick={() => {
                        reset();
                        if (i === 4) navigate("pending");
                        else if (i) filter(n);
                      }}
                    >
                      <span>
                        {n}
                        {icon(
                          [
                            "description",
                            "lock",
                            "shield",
                            "public",
                            "schedule",
                          ][i],
                        )}
                      </span>
                      <strong>
                        {i === 0
                          ? items.length
                          : i === 4
                            ? queue.length
                            : items.filter((k) => k.classification === n)
                                .length}
                      </strong>
                      <small>
                        {
                          [
                            "Across all sources",
                            "Owner only",
                            "Authorized sharing",
                            "Approved for assistant",
                            "Documents to review",
                          ][i]
                        }
                      </small>
                    </button>
                  ),
                )}
              </div>
              <div className="kinfo">
                {icon("shield_lock")} New knowledge is private by default. Only
                information you explicitly approve can become publicly
                available.
              </div>
              {group(
                ["All Knowledge", "Pending Review", ...classes, "Withdrawn"],
                (n) => {
                  reset();
                  if (n === "Pending Review") navigate("pending");
                  else filter(n);
                },
                tab,
              )}
              <div className="kline tools" onChange={() => turn(0)}>
                <input
                  type="search"
                  placeholder="Search knowledge…"
                  value={q}
                  onChange={(e) => search(e.target.value)}
                />
                <select
                  aria-label="Classification"
                  value={access}
                  onChange={(e) => limit(e.target.value)}
                >
                  <option value="">All classifications</option>
                  {options(classes)}
                </select>
                <select
                  aria-label="Source"
                  value={source}
                  onChange={(e) => from(e.target.value)}
                >
                  <option value="">All sources</option>
                  <option value="manual">Manual</option>
                  {docs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Category"
                  value={category}
                  onChange={(e) => cat(e.target.value)}
                >
                  <option value="">All categories</option>
                  {options(categories)}
                </select>
                <select
                  aria-label="Sort"
                  value={sort}
                  onChange={(e) => order(e.target.value)}
                >
                  {options(["Recently updated", "Title"])}
                </select>
                <button
                  aria-label="Change layout"
                  onClick={() => toggle(!grid)}
                >
                  {icon(grid ? "view_list" : "grid_view")}
                </button>
              </div>
              {rows.length ? (
                <>
                  <section className={grid ? "kgrid" : "klist"}>
                    {!grid && (
                      <div className="krow heading">
                        <b>Knowledge title</b>
                        <b>Source</b>
                        <b>Category</b>
                        <b>Classification</b>
                        <b>Approval status</b>
                        <b>Index status</b>
                        <b>Actions</b>
                      </div>
                    )}
                    {rows.slice(page * 8, page * 8 + 8).map((k) => (
                      <div key={k.id} className="krow">
                        <strong>
                          {k.locked
                            ? "Protected identity information"
                            : k.title}
                        </strong>
                        <span>{title(k.source)}</span>
                        <span>{k.category}</span>
                        {badge(k.classification)}
                        <small>{status(k)}</small>
                        <small>{indexStatus(k)}</small>
                        {buttons(k)}
                      </div>
                    ))}
                  </section>
                  <div className="kline">
                    {rows.length} {rows.length === 1 ? "item" : "items"}
                    <div className="kline">
                      <button disabled={!page} onClick={() => turn(page - 1)}>
                        Previous
                      </button>
                      Page {page + 1} of {Math.ceil(rows.length / 8)}
                      <button
                        disabled={(page + 1) * 8 >= rows.length}
                        onClick={() => turn(page + 1)}
                      >
                        Next
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <article className="center">
                  <h2>
                    {items.length
                      ? "No matching knowledge"
                      : "Your knowledge base is ready"}
                  </h2>
                  <p>
                    Process a document or add knowledge manually to get started.
                  </p>
                  <div className="kline">
                    <button onClick={reset}>Clear filters</button>
                    <button onClick={() => go("Document Processing")}>
                      Open Document Processing
                    </button>
                  </div>
                </article>
              )}
            </>
          ) : screen === "pending" ? (
            <>
              <h1>Pending Review</h1>
              <div className="kinfo">
                Pending information remains private until reviewed.
              </div>
              {!queue.length ? (
                <article>You're all caught up.</article>
              ) : (
                <div className="kgrid">
                  {queue.map((d) => {
                    const j = findJob(d.id)!;
                    return (
                      <article key={d.id}>
                        <h2>{d.title}</h2>
                        {badge("Private")}
                        <p>
                          Version {d.number} · {j.pages} pages ·{" "}
                          {dateTime(j.started)}
                        </p>
                        <p>
                          {items.filter((k) => k.job === j.id).length} saved
                          excerpts
                        </p>
                        {j.state === "Review required" ? (
                          <button onClick={() => process(d.id)}>
                            Open OCR Review
                          </button>
                        ) : (
                          <button
                            className="primary"
                            onClick={() => run(() => review(j))}
                          >
                            Review Now
                          </button>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          ) : screen === "review" && sourceDoc ? (
            <>
              <div className="kline">
                <h1>{sourceDoc.title}</h1>
                {badge("Private")}
                {(!sourceDoc.locked || revealed) && (
                  <button
                    className="primary"
                    onClick={() =>
                      run(async () => {
                        const plan = documentPlan(sections);
                        if (
                          !confirm(
                            "Save all " +
                              sections.length +
                              " source sections as up to " +
                              plan.length +
                              " private knowledge entries? This includes unselected text. Existing entries stay unchanged.",
                          )
                        )
                          return;
                        const result = await api(
                          "knowledge/consolidate",
                          "POST",
                          {
                            source: sourceDoc.id,
                            job: job?.id,
                            sourceVersion: sourceDoc.version,
                            sourceRevision: sourceDoc.revision,
                          },
                        );
                        await saved(
                          result.created
                            ? "Saved " +
                                result.created +
                                " private entries. Open Knowledge Base to preview and index them."
                            : "This document has already been saved.",
                        );
                      })
                    }
                  >
                    Save document privately
                  </button>
                )}
                <button onClick={() => process(sourceDoc.id)}>
                  Original Document
                </button>
              </div>
              <div className="mobile">
                {group(["Source", "Knowledge", "Review"], segment, mobile)}
              </div>
              <div className="ksplit">
                <article className={mobile === "Source" ? "" : "hideSmall"}>
                  <h2>Extracted Text</h2>
                  <select
                    value={idx}
                    aria-label="Source section"
                    onChange={(e) => {
                      index(+e.target.value);
                      mark([]);
                    }}
                  >
                    {sections.map((s, i) => (
                      <option key={i} value={i}>
                        {s.source}
                      </option>
                    ))}
                  </select>
                  {sourceDoc.locked && !revealed ? (
                    <button onClick={() => reveal(true)}>Reveal Content</button>
                  ) : (
                    <>
                      <textarea
                        ref={area}
                        readOnly
                        rows={18}
                        value={sourceText}
                      />
                      <button
                        onClick={() => {
                          const a = area.current!,
                            s = a.value
                              .slice(a.selectionStart, a.selectionEnd)
                              .trim();
                          if (!s || s.length > 3000)
                            return fail("Select up to 3,000 characters.");
                          edit(draft(s));
                        }}
                      >
                        Create Knowledge from Selection
                      </button>
                    </>
                  )}
                </article>
                <section
                  className={mobile === "Source" ? "hideSmall" : "stack"}
                >
                  {sourceDoc.locked && !revealed ? (
                    <article>
                      Protected identity information · Private only
                    </article>
                  ) : (
                    candidates
                      .filter(
                        (s) => mobile !== "Review" || excerpts.includes(s),
                      )
                      .map((s) => (
                        <article key={s}>
                          <label className="check">
                            <input
                              type="checkbox"
                              disabled={
                                !excerpts.includes(s) && excerpts.length >= 25
                              }
                              checked={excerpts.includes(s)}
                              onChange={() =>
                                mark(
                                  excerpts.includes(s)
                                    ? excerpts.filter((x) => x !== s)
                                    : [...excerpts, s],
                                )
                              }
                            />
                            <span style={{ whiteSpace: "pre-wrap" }}>{s}</span>
                          </label>
                          <div className="kline">
                            {badge("Private")}
                            <button onClick={() => edit(draft(s))}>
                              Edit excerpt
                            </button>
                          </div>
                        </article>
                      ))
                  )}
                </section>
              </div>
              <div className="kline sticky">
                {excerpts.length} selected · Nothing publishes automatically
                <button
                  disabled={!excerpts.length}
                  onClick={() => run(() => keep(false))}
                >
                  Keep Private
                </button>
                {!sourceDoc.locked && (
                  <button
                    className="primary"
                    disabled={!excerpts.length}
                    onClick={() => run(() => keep(true))}
                  >
                    Review Selected for Publication
                  </button>
                )}
                <button
                  disabled={!!excerpts.length}
                  onClick={() =>
                    run(async () => {
                      await api("knowledge/finish-review", "POST", {
                        job: job?.id,
                      });
                      await saved(
                        "Review finished. Unselected text remains private.",
                      );
                    })
                  }
                >
                  Finish Review
                </button>
              </div>
            </>
          ) : screen === "edit" ? (
            <>
              <h1>{item.id ? "Edit Knowledge Item" : "Add Knowledge"}</h1>
              <div className="kinfo">
                Saving changes withdraws earlier approvals and sharing grants.
                Revised text requires fresh approval.
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(save);
                }}
              >
                <div className="ksplit wide">
                  <article>
                    {(["title", "category", "text", "tags"] as const).map(
                      (key) => (
                        <label key={key}>
                          {
                            {
                              title: "Knowledge title",
                              category: "Category",
                              text: "Knowledge content",
                              tags: "Tags",
                            }[key]
                          }
                          {key === "category" ? (
                            <select
                              value={item.category}
                              onChange={(e) => {
                                focus({ ...item, category: e.target.value });
                                change(true);
                              }}
                            >
                              {options(categories)}
                            </select>
                          ) : key === "text" ? (
                            <textarea
                              rows={9}
                              required
                              maxLength={3000}
                              value={item.text}
                              onChange={(e) => {
                                focus({ ...item, text: e.target.value });
                                change(true);
                              }}
                            />
                          ) : (
                            <input
                              required={key === "title"}
                              maxLength={key === "title" ? 120 : 200}
                              value={item[key]}
                              onChange={(e) => {
                                focus({ ...item, [key]: e.target.value });
                                change(true);
                              }}
                            />
                          )}
                        </label>
                      ),
                    )}
                    <small>{item.text.length} / 3000 characters</small>
                    <strong>
                      Source · {title(item.source)} {item.reference}
                    </strong>
                    {!item.id && !item.source && (
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            !dirty ||
                            confirm("Discard draft and select an extraction?")
                          )
                            navigate("pending");
                        }}
                      >
                        Choose a reviewed extraction
                      </button>
                    )}
                  </article>
                  <article>
                    <h2>Classification</h2>
                    {accessOptions(item.locked ? ["Private"] : classes)}
                    <small>
                      {item.locked
                        ? "Permanently private"
                        : "Choosing Public saves a private draft for approval."}
                    </small>
                  </article>
                </div>
                <div className="kline sticky">
                  <button type="button" onClick={home}>
                    Cancel
                  </button>
                  <button type="submit" className="primary">
                    {vis === "Public"
                      ? "Continue to Approval"
                      : vis === "Private"
                        ? "Save as Private"
                        : "Save as Restricted"}
                  </button>
                </div>
              </form>
            </>
          ) : screen === "details" ? (
            <>
              <div className="kline">
                <h1>
                  {item.locked ? "Protected Identity Knowledge" : item.title}
                </h1>
                {badge(item.classification)}
                <small>
                  Version {item.revision} · {dateTime(item.updated)}
                </small>
              </div>
              <div className={item.locked ? "privateNotice" : "kinfo"}>
                {item.locked
                  ? "Permanently private. Sharing and publication are disabled."
                  : item.stale
                    ? "Source changed. Review a new extraction to create current knowledge."
                    : "Knowledge approval never grants access to the original document."}
              </div>
              <div className="ksplit wide">
                <article>
                  <h2>Knowledge Content</h2>
                  <p>{item.locked && !revealed ? "••••••••" : item.text}</p>
                  {item.locked && (
                    <button onClick={() => reveal(!revealed)}>
                      {revealed ? "Hide" : "Reveal"} Content
                    </button>
                  )}
                  <small>
                    {item.category} {item.locked && !revealed ? "" : item.tags}
                  </small>
                  <h3>Source information</h3>
                  {title(item.source)} {item.reference}
                  {sourceButton(item)}
                </article>
                <article>
                  <h2>Access &amp; Visibility</h2>
                  <h3>Retrieval Information</h3>
                  {indexStatus(item)}
                  {status(item)}
                  <p>
                    Public assistant ·{" "}
                    {item.classification === "Public" ? "Approved" : "Excluded"}
                  </p>
                  <p>Original download · Not granted</p>
                  {!item.stale && (
                    <button onClick={() => edit(item)}>Edit Knowledge</button>
                  )}
                  {!item.locked && !item.stale && (
                    <button onClick={() => details(item, "classification")}>
                      Change Classification
                    </button>
                  )}
                  {item.classification === "Public" ? (
                    <button
                      className="danger"
                      onClick={() => details(item, "withdraw")}
                    >
                      Withdraw from Public
                    </button>
                  ) : (
                    !item.stale &&
                    !item.locked && (
                      <button
                        className="primary"
                        onClick={() => run(() => approval([item]))}
                      >
                        Review for Publication
                      </button>
                    )
                  )}
                  <button
                    onClick={() =>
                      run(async () => {
                        versions(
                          await api("knowledge/" + item.id + "/approvals"),
                        );
                        compare(1);
                        navigate("history");
                      })
                    }
                  >
                    View History
                  </button>
                  <button
                    className="danger"
                    onClick={() => {
                      if (
                        confirm(
                          "Permanently delete this knowledge and all its versions?",
                        )
                      )
                        void run(async () => {
                          await api(
                            "knowledge/" + item.id,
                            "DELETE",
                            undefined,
                            item.version,
                          );
                          await saved("Knowledge deleted.");
                        });
                    }}
                  >
                    Delete Knowledge
                  </button>
                </article>
              </div>
            </>
          ) : screen === "classification" || screen === "withdraw" ? (
            <div className="overlay">
              <article role="dialog">
                <h2>
                  {screen === "withdraw"
                    ? "Withdraw from Public?"
                    : "Change Classification"}
                </h2>
                {item.title}
                {badge(item.classification)}
                {accessOptions(
                  item.classification === "Public"
                    ? classes.slice(0, 2)
                    : classes,
                )}
                <div className="kinfo">
                  Previous access will be withdrawn immediately. Previously
                  shared responses cannot be recalled. Restricted access
                  requires a new grant.
                </div>
                <div className="kline">
                  <button onClick={() => details(item)}>Cancel</button>
                  <button
                    className={screen === "withdraw" ? "danger" : "primary"}
                    onClick={() =>
                      run(async () => {
                        if (vis === "Public") return approval([item]);
                        await api(
                          screen === "withdraw"
                            ? "approvals/" + item.version + "/withdraw"
                            : "knowledge/" + item.id + "/classification",
                          "POST",
                          { classification: vis },
                          item.version,
                        );
                        await saved(
                          "Classification updated. Previous access withdrawn.",
                        );
                      })
                    }
                  >
                    {vis === "Public"
                      ? "Continue to Publication Review"
                      : screen === "withdraw"
                        ? "Withdraw Knowledge"
                        : "Confirm Change"}
                  </button>
                </div>
              </article>
            </div>
          ) : screen === "history" ? (
            <>
              <h1>Knowledge History</h1>
              <div className="ksplit">
                <article>
                  {history.map((k, i) => (
                    <button key={k.version} onClick={() => compare(i)}>
                      Version {k.revision} · {k.event} · {k.classification} ·{" "}
                      {dateTime(k.updated)}
                    </button>
                  ))}
                </article>
                <article>
                  <h2>Compare Versions</h2>
                  {item.locked && !revealed ? (
                    <button onClick={() => reveal(true)}>Reveal Content</button>
                  ) : (
                    [history[previous], history[0]]
                      .filter(Boolean)
                      .map((k, i) => (
                        <div key={i}>
                          <strong>
                            Version {k.revision} · {k.title}
                          </strong>
                          <p>{k.text}</p>
                        </div>
                      ))
                  )}
                </article>
              </div>
            </>
          ) : screen === "sensitive" ? (
            <>
              <h1>Sensitive Information Detected</h1>
              <div role="alert">
                Publication or sharing blocked. Protected identity records must
                remain private. Check for identifiers, contact details, payment
                information and credentials.
              </div>
              <article>
                <h2>Protected content · ••••••••</h2>
                <p>
                  Automated checks may miss sensitive details. Review the exact
                  text before sharing.
                </p>
                {!item.locked && (
                  <button onClick={() => edit(item)}>
                    Edit &amp; Redact Content
                  </button>
                )}
                <button
                  onClick={() => {
                    choose("Private");
                    if (item.id) details(item);
                    else navigate("edit");
                  }}
                >
                  {item.id ? "Review private item" : "Back to private draft"}
                </button>
                <button onClick={home}>Return to Knowledge</button>
              </article>
            </>
          ) : previewing || screen === "published" ? (
            <>
              <h1>Public Knowledge Preview</h1>
              <div className="kinfo">
                Illustrative preview only. No live AI is connected.
              </div>
              <div className="ksplit">
                <article>
                  <h2>Public text</h2>
                  {selected.map((k) => (
                    <div key={k.id}>
                      <strong>{k.title}</strong>
                      <p>{k.text}</p>
                    </div>
                  ))}
                </article>
                <article>
                  <h2>Illustrative visitor preview</h2>
                  {selected.slice(0, 3).map((k) => (
                    <div key={k.id}>
                      <div className="question">
                        What can you tell me about {k.title}?
                      </div>
                      <p className="kinfo">{k.text}</p>
                    </div>
                  ))}
                </article>
              </div>
              <button
                onClick={() =>
                  screen === "published" ? home() : preview(false)
                }
              >
                Close Preview
              </button>
            </>
          ) : (
            <>
              <div className="kline">
                <h1>Review Before Publishing</h1>
                <button onClick={() => preview(true)}>
                  Open Public Preview
                </button>
              </div>
              <div className="ksplit wide">
                <section className="stack">
                  {selected.map((k, i) => (
                    <article key={k.id}>
                      <h2>{k.title}</h2>
                      <p>{k.text}</p>
                      <small>
                        {title(k.source)} · Version {k.revision} · {k.reference}
                      </small>
                      <div className="kline">
                        <button onClick={() => edit(k)}>Edit</button>
                        <button
                          className="danger"
                          onClick={() => {
                            confirmApproval(false);
                            if (selected.length === 1) return home();
                            pick(selected.filter((x) => x.id !== k.id));
                            tokenize(tokens.filter((_, n) => i !== n));
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    </article>
                  ))}
                </section>
                <article>
                  <h2>Publication Summary</h2>
                  {selected.length} selected
                  <p>
                    Only the titles and exact excerpts shown will be published.
                    Original files, source references, tags and other metadata
                    remain excluded.
                  </p>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={confirmed}
                      onChange={(e) => confirmApproval(e.target.checked)}
                    />
                    I have reviewed the selected content and approve its use by
                    my public AI assistant.
                  </label>
                  <button
                    className="primary"
                    disabled={!confirmed}
                    onClick={() =>
                      run(async () => {
                        await api(
                          "approvals/" + tokens[0] + "/publish",
                          "POST",
                          {
                            confirmed: true,
                            version: selected[0].version,
                            additional: tokens.slice(1),
                          },
                        );
                        await saved(
                          "Published " +
                            selected.length +
                            (selected.length === 1
                              ? " approved item."
                              : " approved items."),
                        );
                      })
                    }
                  >
                    Approve and Publish
                  </button>
                  <button onClick={home}>Cancel</button>
                </article>
              </div>
            </>
          )}
        </fieldset>
      )}
    </main>
  );
}
