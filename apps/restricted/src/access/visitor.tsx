import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Download, dateTime, type Item } from "../../../shared/resources";
import "../../../owner/src/auth/login.css";
import "../../../owner/src/auth/session.css";
import "../../../owner/src/auth/module.css";
import "./visitor.css";

const base = "/api/v1/restricted/";
type Access = {
  items: Item[];
  until: number;
  expires: number;
  csrfToken: string;
};
const messages: Record<string, string[]> = {
  LINK_EXPIRED: [
    "This link has expired",
    "The shared resources are no longer available. Contact the owner for a new link.",
  ],
  LINK_REVOKED: [
    "Access has been revoked",
    "The owner has withdrawn access to this shared link.",
  ],
  SESSION_EXPIRED: [
    "Session expired",
    "Reopen the original link if it is still valid.",
  ],
  RATE_LIMITED: [
    "Too many attempts",
    "Wait a minute before opening the original link again.",
  ],
  CLOSED: ["Access closed", "You’ve signed out of the shared view."],
  UNAVAILABLE: [
    "Access unavailable",
    "This link is invalid or you do not have permission to access this resource.",
  ],
};
let fragment = location.hash.slice(1);
if (location.hash) history.replaceState(null, "", location.pathname);
function Visitor() {
  const [access, set] = useState<Access | null>(null);
  const [code, error] = useState(
    location.search === "?closed" && !fragment ? "CLOSED" : "",
  );
  const [retry, refresh] = useState(0);
  useEffect(() => {
    if (code) return;
    let alive = true,
      running = false,
      expiry: number | undefined;
    const controller = new AbortController();
    async function read() {
      if (!alive || running) return;
      running = true;
      try {
        if (fragment) {
          const secret = fragment;
          fragment = "";
          const res = await fetch(base + "auth/redeem", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ secret }),
            signal: controller.signal,
            redirect: "error",
          });
          if (!res.ok) throw new Error((await res.json()).code);
        }
        const res = await fetch(base + "resources", {
          cache: "no-store",
          signal: controller.signal,
          redirect: "error",
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.code);
        if (!alive) return;
        if (data.until <= Date.now()) throw new Error("SESSION_EXPIRED");
        set(data);
        clearTimeout(expiry);
        expiry = window.setTimeout(
          () => {
            set(null);
            void read();
          },
          data.until - Date.now() + 10,
        );
      } catch (e) {
        if (alive) {
          alive = false;
          clearTimeout(expiry);
          set(null);
          error(
            e instanceof Error && Object.hasOwn(messages, e.message)
              ? e.message
              : "UNAVAILABLE",
          );
        }
      } finally {
        running = false;
      }
    }
    const check = () => {
      if (!document.hidden) void read();
    };
    const conceal = () => {
      set(null);
      if (!document.hidden) check();
    };
    const onHash = () => location.reload();
    void read();
    const timer = setInterval(check, 30000);
    window.addEventListener("focus", check);
    window.addEventListener("hashchange", onHash);
    document.addEventListener("visibilitychange", conceal);
    return () => {
      alive = false;
      controller.abort();
      clearInterval(timer);
      clearTimeout(expiry);
      window.removeEventListener("focus", check);
      window.removeEventListener("hashchange", onHash);
      document.removeEventListener("visibilitychange", conceal);
    };
  }, [retry, code]);
  async function close() {
    if (!access) return;
    const res = await fetch(base + "auth/logout", {
      method: "POST",
      headers: { "X-CSRF-Token": access.csrfToken },
    }).catch(() => null);
    if (res?.ok) location.replace("/?closed");
    else refresh((n) => n + 1);
  }
  const [title, detail] = messages[code] || [];
  return (
    <div className="workspace visitor">
      <header>
        <div>
          <div className="logo">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m12 2 8.5 5v10L12 22l-8.5-5V7z M12 7l4.4 2.5v5L12 17l-4.4-2.5v-5z" />
            </svg>
            MySelf AI
          </div>
          <span className="pill">Restricted access</span>
        </div>
      </header>
      <main className="m01">
        {access ? (
          <>
            <div>
              <h1>Shared resources</h1>
              <p>You can access only the resources shared with you.</p>
            </div>
            <div className="notice">
              Access expires {dateTime(access.expires)} · Session ends{" "}
              {dateTime(access.until)}
            </div>
            {access.items.map((r) => (
              <article key={r.id} className="row">
                <div>
                  <small>
                    {r.kind === "DOCUMENT"
                      ? "Original document · " + r.size + " bytes"
                      : "Permitted knowledge"}
                  </small>
                  <h2>{r.name}</h2>
                  {r.text && <p>{r.text}</p>}
                </div>
                {r.kind === "DOCUMENT" && (
                  <Download
                    item={r}
                    role="restricted"
                    onDenied={() => {
                      set(null);
                      refresh((n) => n + 1);
                    }}
                  />
                )}
              </article>
            ))}
            <div className="row">
              <small>Temporary shared view · Development samples</small>
              <button onClick={close}>Close access</button>
            </div>
          </>
        ) : code ? (
          <article className="unavailable" role="status">
            <span aria-hidden="true">
              {code === "LINK_EXPIRED" ? "◷" : "⊘"}
            </span>
            <h1>{title}</h1>
            <p>{detail}</p>
          </article>
        ) : (
          <p role="status">Checking access…</p>
        )}
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Visitor />);
