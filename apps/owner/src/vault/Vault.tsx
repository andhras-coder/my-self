import { useEffect, useState, useRef, type FormEvent } from "react";
import {
  Download,
  original,
  sha256,
  dateTime,
  type Item,
} from "../../../shared/resources";
import "./vault.css";

export type Doc = Item & {
  title: string;
  description: string;
  category: string;
  tags: string;
  classification: string;
  locked: boolean;
  type: string;
  created: number;
  updated: number;
  number: number;
};
type Mode =
  | "Upload document"
  | "Document details"
  | "Edit metadata"
  | "Replace document"
  | "Delete document"
  | "Storage usage";
const size = (n: number) =>
  n < 1000
    ? n + " B"
    : n < 1000000
      ? +(n / 1000).toFixed(1) + " KB"
      : +(n / 1000000).toFixed(2) + " MB";
const errors: Record<string, string> = {
  INVALID_METADATA: "Check your document name and metadata.",
  UNSUPPORTED_FORMAT:
    "The file is damaged, unsupported or does not match its extension.",
  FILE_SIZE: "Choose a nonempty file up to 10 MB.",
  DOCUMENT_LIMIT: "Your vault already contains 100 documents.",
  STORAGE_LIMIT: "This file exceeds the 250 MB vault limit.",
  UPLOAD_BUSY: "Other uploads are in progress. Try again shortly.",
  STALE_REVISION:
    "This document or upload changed. Close and refresh before retrying.",
  INTEGRITY: "Integrity check failed. Choose the original again.",
  INVALID_FILENAME: "Check the filename and extension.",
};
const label = (d: Doc) =>
  d.locked
    ? "Private · Identity"
    : d.classification === "PRIVATE"
      ? "Private"
      : "Restricted";
function Preview({ doc, refresh }: { doc: Doc; refresh: () => void }) {
  const [content, set] = useState(""),
    [message, note] = useState("Verifying original…");
  useEffect(() => {
    let active = true,
      url = "";
    original(doc, "owner", refresh)
      .then(async (b) => {
        if (!active) return;
        if (doc.type === "txt") {
          const text = await b.slice(0, 65536).text();
          if (active) set(text);
        } else if (["jpg", "jpeg", "png"].includes(doc.type)) {
          url = URL.createObjectURL(
            b.slice(0, b.size, doc.type === "png" ? "image/png" : "image/jpeg"),
          );
          set(url);
        }
        if (active) note("Integrity verified");
      })
      .catch(() => {
        if (active) note("Original unavailable or failed verification.");
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [doc]);
  return (
    <>
      <div className="vpreview">
        {content ? (
          doc.type === "txt" ? (
            <pre>
              {content}
              {doc.size > 65536 ? "…" : ""}
            </pre>
          ) : (
            <img alt={doc.title} src={content} />
          )
        ) : (
          <>
            <strong>{doc.type.toUpperCase()}</strong>
            <p>Preview unavailable</p>
          </>
        )}
      </div>
      <small role="status">{message}</small>
    </>
  );
}
export function Vault({
  openIndex,
  knowledge,
  csrf,
  refresh,
  process,
}: {
  process: (id: string) => void;
  openIndex: (id?: string, source?: string) => void;
  knowledge: (entry: import("../knowledge/Knowledge").Entry) => void;
  csrf: string;
  refresh: () => void;
}) {
  const [jobs, setJobs] = useState<import("../processing/Processing").Job[]>(
    [],
  );
  const [indexes, setIndexes] = useState<
    import("../retrieval/ranking").RecordInfo[]
  >([]);
  const [facts, setFacts] = useState<
    { source: string; classification: string }[] | null
  >(null);
  const [docs, setDocs] = useState<Doc[]>([]),
    [loading, load] = useState(true),
    [error, fail] = useState(""),
    [notice, say] = useState("");
  const [query, search] = useState(""),
    [type, filter] = useState(""),
    [category, choose] = useState(""),
    [access, restrict] = useState(""),
    [sort, order] = useState("Newest"),
    [grid, toggle] = useState(false),
    [page, turn] = useState(0);
  const [mode, show] = useState<Mode>(),
    [doc, select] = useState<Doc>(),
    [file, pick] = useState<File>(),
    [identity, lock] = useState(false),
    [dirty, change] = useState(false),
    [busy, wait] = useState(false),
    [progress, report] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const used = docs.reduce((s, d) => s + d.size, 0);
  const visible = docs
    .filter(
      (d) =>
        (!type || d.type === type) &&
        (!category || d.category === category) &&
        (!access || d.classification === access) &&
        [
          d.title,
          d.name,
          d.category,
          d.description,
          d.tags,
          d.type,
          d.classification,
        ]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) =>
      sort === "Name"
        ? a.title.localeCompare(b.title)
        : sort === "Size"
          ? b.size - a.size
          : sort === "Oldest"
            ? a.updated - b.updated
            : b.updated - a.updated,
    );
  const clear = () => {
    search("");
    filter("");
    choose("");
    restrict("");
    turn(0);
  };
  async function api(
    path: string,
    method = "GET",
    data?: unknown,
    revision?: number,
    hash?: string,
  ) {
    const headers = new Headers();
    if (method !== "GET") headers.set("X-CSRF-Token", csrf);
    if (revision) headers.set("If-Match", '"' + revision + '"');
    if (hash) headers.set("X-Chunk-SHA256", hash);
    if (data)
      headers.set(
        "Content-Type",
        hash ? "application/octet-stream" : "application/json",
      );
    const r = await fetch("/api/v1/owner/" + path, {
      method,
      headers,
      body: data instanceof ArrayBuffer ? data : JSON.stringify(data),
      cache: "no-store",
      redirect: "error",
    });
    if (r.status === 401) refresh();
    if (r.status === 404 && (path === "documents" || path === "uploads"))
      throw Error(
        "Vault API missing. Stop the old server with Ctrl+C and run npm run dev:owner again.",
      );
    const result = await r.json();
    if (!r.ok)
      throw Error(
        errors[result.code] || "Vault unavailable. Refresh and try again.",
      );
    return result;
  }
  async function reload() {
    load(true);
    fail("");
    try {
      setDocs(await api("documents"));
      setFacts((await api("knowledge").catch(() => null))?.items ?? null);
      setIndexes((await api("index").catch(() => null))?.items ?? []);
      setJobs((await api("processing/jobs").catch(() => null))?.items ?? []);
      turn(0);
    } catch (err) {
      fail(err instanceof Error ? err.message : "Unable to load documents.");
    } finally {
      load(false);
    }
  }
  useEffect(() => {
    void reload();
  }, []);
  function open(m: Mode, d?: Doc) {
    select(d);
    pick(undefined);
    lock(!!d?.locked);
    show(m);
    fail("");
    say("");
    change(false);
    report(0);
    dialog.current?.showModal();
  }
  function close() {
    if (busy || (dirty && !confirm("Discard unsaved changes?"))) return;
    dialog.current?.close();
    show(undefined);
    fail("");
  }
  const upload = mode === "Upload document" || mode === "Replace document";
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    const meta = {
      ...fields,
      classification:
        identity || mode === "Replace document"
          ? "PRIVATE"
          : fields.classification,
      identity,
    };
    const path = "documents/" + doc?.id;
    let staged = "";
    wait(true);
    fail("");
    report(0);
    try {
      if (mode === "Delete document")
        await api(path, "DELETE", undefined, doc?.revision);
      else if (mode === "Edit metadata")
        await api(path + "/metadata", "PATCH", meta, doc?.revision);
      else if (upload) {
        if (!file) throw Error("Select a file first.");
        if (!file.size || file.size > 10000000) throw Error(errors.FILE_SIZE);
        const { uploadId, chunkSize } = await api(
          doc ? path + "/replacement-uploads" : "uploads",
          "POST",
          {
            ...meta,
            name: file.name,
            size: file.size,
            title: fields.title || file.name,
          },
          doc?.revision,
        );
        staged = "uploads/" + uploadId;
        const data = await file.arrayBuffer();
        let count = 0;
        for (let i = 0; i < data.byteLength; i += chunkSize) {
          const chunk = data.slice(i, i + chunkSize);
          await api(
            staged + "/chunks/" + count,
            "PUT",
            chunk,
            undefined,
            await sha256(chunk),
          );
          count++;
          report(Math.round(95 * Math.min(1, (i + chunkSize) / file.size)));
        }
        await api(staged + "/finalize", "POST", {
          chunkCount: count,
          sha256: await sha256(data),
        });
        staged = "";
      }
      dialog.current?.close();
      show(undefined);
      change(false);
      clear();
      say(
        mode === "Delete document"
          ? "Document deleted and access removed."
          : mode === "Replace document"
            ? "New version saved privately. Review sharing before granting access."
            : mode === "Edit metadata"
              ? "Metadata saved. Review any previous links."
              : "Document uploaded.",
      );
      await reload();
    } catch (err) {
      if (staged) await api(staged, "DELETE").catch(() => {});
      fail(err instanceof Error ? err.message : "Unable to save. Try again.");
    } finally {
      wait(false);
    }
  }
  const types = Array.from(new Set(docs.map((d) => d.type)));
  const full = used >= 250000000 || docs.length >= 100;
  return (
    <main className="vault">
      <div className="vline">
        <div>
          <h1>Document Vault</h1>
          <p>Keep your originals organized and private.</p>
        </div>
        <button
          className="primary"
          disabled={full || loading || (!!error && !mode)}
          onClick={() => open("Upload document")}
        >
          ＋ Upload document
        </button>
      </div>
      <div className="vstats">
        <div>
          Total documents
          <strong>
            {docs.length} <small>/ 100</small>
          </strong>
        </div>
        <button onClick={() => open("Storage usage")}>
          Storage used ↗
          <strong>
            {size(used)} <small>/ 250 MB</small>
          </strong>
          <progress max={250000000} value={used} />
        </button>
        <div>
          Private documents
          <strong>
            {docs.filter((d) => d.classification === "PRIVATE").length}
          </strong>
        </div>
      </div>
      {full || used >= 225000000 || docs.length >= 90 ? (
        <p className="vwarning">
          {full ? "Vault limit reached." : "Approaching capacity."} Review
          storage before uploading.
        </p>
      ) : null}
      {notice && <p role="status">{notice}</p>}
      <div className="vpanel">
        <div className="vtools" onChange={() => turn(0)}>
          <input
            placeholder="Search documents…"
            aria-label="Search documents"
            type="search"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <select
            aria-label="File type"
            value={type}
            onChange={(e) => filter(e.target.value)}
          >
            <option value="">All types</option>
            {types.map((t) => (
              <option key={t} value={t}>
                {t.toUpperCase()}
              </option>
            ))}
          </select>
          <select
            aria-label="Category"
            value={category}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">All categories</option>
            {Array.from(
              new Set(docs.map((d) => d.category).filter(Boolean)),
            ).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <select
            aria-label="Classification"
            value={access}
            onChange={(e) => restrict(e.target.value)}
          >
            <option value="">All access</option>
            <option value="PRIVATE">Private</option>
            <option value="RESTRICTED">Restricted</option>
          </select>
          <select
            value={sort}
            aria-label="Sort documents"
            onChange={(e) => order(e.target.value)}
          >
            {["Newest", "Oldest", "Name", "Size"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <button onClick={() => toggle(!grid)}>
            {grid ? "☰ List" : "▦ Grid"}
          </button>
        </div>
        {loading ? (
          <p role="status">Loading documents…</p>
        ) : error && !mode ? (
          <div role="alert">
            {error}
            <button onClick={reload}>Retry</button>
          </div>
        ) : !visible.length ? (
          <div className="vempty">
            <h2>
              {docs.length ? "No matching documents" : "Your vault is ready"}
            </h2>
            {docs.length ? (
              <button onClick={clear}>Clear filters</button>
            ) : (
              <p>Upload your first document to get started.</p>
            )}
          </div>
        ) : (
          <>
            {!grid && (
              <div className="vrow vhead">
                <span>Document name</span>
                <span>Category</span>
                <span>Access</span>
                <span>Size</span>
                <span>Updated</span>
                <span />
              </div>
            )}
            <div className={grid ? "vgrid" : ""}>
              {visible.slice(page * 9, page * 9 + 9).map((d) => (
                <div className="vrow" key={d.id}>
                  <button
                    className="vname"
                    onClick={() => open("Document details", d)}
                  >
                    <b>{d.type.toUpperCase()}</b>
                    <span>{d.title}</span>
                  </button>
                  <span>
                    {d.category || "Uncategorized"}
                    <button onClick={() => process(d.id)}>
                      {jobs.find((j) => j.document === d.id)?.state ||
                        "Process Document"}
                    </button>
                  </span>
                  <span className="vbadge">{label(d)}</span>
                  <span>{size(d.size)}</span>
                  <span>{new Date(d.updated).toLocaleDateString()}</span>
                  <button
                    aria-label={"Actions for " + d.title}
                    onClick={() => open("Document details", d)}
                  >
                    •••
                  </button>
                </div>
              ))}
            </div>
            <div className="vline vpages">
              {visible.length} {visible.length === 1 ? "document" : "documents"}
              <div className="vline">
                <button disabled={!page} onClick={() => turn(page - 1)}>
                  Previous
                </button>
                {page + 1} / {Math.ceil(visible.length / 9)}
                <button
                  disabled={(page + 1) * 9 >= visible.length}
                  onClick={() => turn(page + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>
      <dialog
        ref={dialog}
        aria-labelledby="vtitle"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
      >
        <div className="vline">
          <h2 id="vtitle">{mode}</h2>
          <button disabled={busy} aria-label="Close" onClick={close}>
            ×
          </button>
        </div>
        {mode === "Storage usage" ? (
          <>
            <h3>{size(250000000 - used)} available</h3>
            <progress max={250000000} value={used} />
            <p>
              {size(used)} of 250 MB · {docs.length} of 100 originals · 10 MB
              per file
            </p>
            {types.map((t) => (
              <p key={t}>
                {t.toUpperCase()} ·{" "}
                {size(
                  docs
                    .filter((d) => d.type === t)
                    .reduce((s, d) => s + d.size, 0),
                )}
              </p>
            ))}
            <h3>Largest documents</h3>
            {[...docs]
              .sort((a, b) => b.size - a.size)
              .slice(0, 5)
              .map((d) => (
                <button key={d.id} onClick={() => open("Document details", d)}>
                  {d.title} · {size(d.size)}
                </button>
              ))}
          </>
        ) : mode === "Document details" && doc ? (
          <>
            <h3>{doc.title}</h3>
            <span className="vbadge">{label(doc)}</span>
            {doc.locked && (
              <p>
                This identity document is permanently private. Only you can
                access it.
              </p>
            )}
            <Preview doc={doc} refresh={refresh} />
            <h3>Knowledge</h3>
            <button onClick={() => openIndex(undefined, doc.id)}>
              View Index Status ·{" "}
              {indexes
                .filter((i) => i.source === doc.id)
                .reduce((n, i) => n + i.count, 0)}{" "}
              chunks
            </button>
            <p>
              {facts
                ? ["Private", "Restricted", "Public"]
                    .map(
                      (c) =>
                        c +
                        " " +
                        facts.filter(
                          (k) => k.source === doc.id && k.classification === c,
                        ).length,
                    )
                    .join(" · ")
                : "Knowledge counts unavailable"}
            </p>
            <button onClick={() => knowledge({ id: doc.id })}>
              View Related Knowledge
            </button>
            <button onClick={() => process(doc.id)}>
              Document Processing ·{" "}
              {jobs.find((j) => j.document === doc.id)?.state ||
                "Not processed"}
            </button>
            <p>
              {doc.name} · {size(doc.size)} · Version {doc.number}
            </p>
            {(doc.category || doc.tags) && (
              <p>{[doc.category, doc.tags].filter(Boolean).join(" · ")}</p>
            )}
            {doc.description && <p>{doc.description}</p>}
            <p>
              Uploaded {dateTime(doc.created)}
              <br />
              Updated {dateTime(doc.updated)}
            </p>
            <Download
              item={{ ...doc, kind: "DOCUMENT" }}
              role="owner"
              onDenied={refresh}
            />
            <div className="vtools">
              {(
                [
                  "Edit metadata",
                  "Replace document",
                  "Delete document",
                ] as const
              ).map((m) => (
                <button
                  key={m}
                  className={m === "Delete document" ? "vdanger" : ""}
                  onClick={() => open(m, doc)}
                >
                  {m}
                </button>
              ))}
            </div>
          </>
        ) : (
          mode && (
            <form key={mode} onSubmit={submit} onChange={() => change(true)}>
              {doc && (
                <p>
                  {doc.name} · {size(doc.size)} · Version {doc.number}
                </p>
              )}
              {mode === "Delete document" ? (
                <p className="vwarning">
                  Permanently delete this original? Access through existing
                  links will end immediately. Related knowledge and its history
                  will also be deleted. This cannot be undone.
                </p>
              ) : (
                <>
                  {upload && (
                    <>
                      {doc && (
                        <p className="vwarning">
                          Version {doc.number + 1} will be private. Existing
                          links will lose access. Related knowledge will need a
                          fresh review.
                        </p>
                      )}
                      <label
                        className="vdrop"
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (!busy) {
                            pick(e.dataTransfer.files[0]);
                            change(true);
                          }
                        }}
                      >
                        <strong>
                          {file
                            ? file.name + " · " + size(file.size)
                            : "Drop a file here or browse"}
                        </strong>
                        <input
                          hidden={!!file}
                          key={file ? "picked" : "empty"}
                          disabled={busy}
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx,.txt"
                          onChange={(e) => pick(e.target.files?.[0])}
                        />
                        PDF, JPEG, PNG, DOCX, XLSX or TXT · Up to 10 MB
                      </label>
                      {file && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => pick(undefined)}
                        >
                          Remove file
                        </button>
                      )}
                    </>
                  )}
                  <label>
                    Document name
                    <input
                      name="title"
                      required={!!doc}
                      defaultValue={doc?.title}
                      placeholder={file?.name || "Defaults to filename"}
                      maxLength={150}
                    />
                  </label>
                  <label>
                    Category
                    <input
                      name="category"
                      defaultValue={doc?.category}
                      maxLength={80}
                      placeholder="Education, work, personal…"
                    />
                  </label>
                  <label>
                    Description
                    <textarea
                      name="description"
                      defaultValue={doc?.description}
                      maxLength={1000}
                    />
                  </label>
                  <label>
                    Tags
                    <input
                      name="tags"
                      defaultValue={doc?.tags}
                      maxLength={250}
                      placeholder="Comma-separated tags"
                    />
                  </label>
                  <label className="vcheck">
                    <input
                      type="checkbox"
                      checked={identity}
                      disabled={doc?.locked}
                      onChange={(e) => lock(e.target.checked)}
                    />
                    Identity document · Always private
                  </label>
                  <label>
                    Classification
                    <select
                      name="classification"
                      key={String(identity)}
                      disabled={identity || mode === "Replace document"}
                      defaultValue={
                        identity || mode === "Replace document"
                          ? "PRIVATE"
                          : doc?.classification || "PRIVATE"
                      }
                    >
                      <option value="PRIVATE">Private · Owner only</option>
                      <option value="RESTRICTED">
                        Restricted · Eligible for shared links
                      </option>
                    </select>
                  </label>
                  <small>
                    {identity
                      ? "Identity originals cannot be shared."
                      : "Private by default. Mark all identity records above. Changes invalidate existing links."}
                  </small>
                </>
              )}
              {error && <p role="alert">{error}</p>}
              {busy && upload && <progress max={100} value={progress} />}
              <div className="vline">
                <button type="button" disabled={busy} onClick={close}>
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className={mode === "Delete document" ? "vdanger" : "primary"}
                >
                  {busy
                    ? "Saving…"
                    : mode === "Edit metadata"
                      ? "Save changes"
                      : mode}
                </button>
              </div>
            </form>
          )
        )}
      </dialog>
    </main>
  );
}
