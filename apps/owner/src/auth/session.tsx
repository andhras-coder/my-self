import { Vault } from "../vault/Vault";
import { Resources } from "../resources/resources";
import { Knowledge, type Entry } from "../knowledge/Knowledge";
import { Retrieval } from "../retrieval/Retrieval";
import { Processing } from "../processing/Processing";
import { Links } from "../sharing/links";
import { Settings, Sensitive } from "./security";
import "./module.css";
import {
  useEffect,
  useState,
  useRef,
  useCallback,
  type ComponentType,
} from "react";
import "./session.css";

type Session = {
  createdAt: string;
  idleExpiresAt: string;
  absoluteExpiresAt: string;
  csrfToken: string;
};
export type Notice =
  "expired" | "revoked" | "out" | "updated" | "uncertain" | null;
type Modal = "logout" | "all" | "warning" | null;
type Props = {
  Login: ComponentType<{ notice: Notice; onLogin: () => void }>;
  Logo: ComponentType;
};
const base = "/api/v1/owner/auth/";
const channel = new BroadcastChannel("owner-session");
const format = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

export function SessionApp({ Login, Logo }: Props) {
  const [page, go] = useState("Workspace");
  const [processingId, setProcessingId] = useState<string>();
  const [entry, setEntry] = useState<Entry>();
  const [target, setTarget] = useState<{ id?: string; source?: string }>({});
  function openIndex(id?: string, source?: string) {
    setTarget({ id, source });
    go("Knowledge Base");
  }
  function knowledge(entry: Entry) {
    setEntry(entry);
    go("Knowledge");
  }
  const [expanded, expand] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [status, setStatus] = useState<"checking" | "ready" | "failed">(
    "checking",
  );
  const [modal, setModal] = useState<Modal>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now);
  const generation = useRef(0);
  const pending = useRef(false);
  const active = useRef(false);
  const lastTouch = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  const finish = useCallback((reason: Notice) => {
    setEntry(undefined);
    setProcessingId(undefined);
    go("Workspace");
    expand(false);
    active.current = false;
    setSession(null);
    setNotice(reason);
    setStatus("ready");
    setModal(null);
    setError("");
  }, []);
  const request = useCallback(
    async (action = "session", current?: Session, afterLogin = false) => {
      const write = action !== "session";
      if (pending.current) return;
      const seq = ++generation.current;
      if (write) {
        pending.current = true;
        setBusy(true);
        setError("");
      }
      try {
        const response = await fetch(base + action, {
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(10000),
          ...(write
            ? {
                method: "POST",
                headers: { "X-CSRF-Token": current!.csrfToken },
              }
            : {}),
        });
        const data = response.status === 204 ? null : await response.json();
        if (seq !== generation.current) return;
        if (response.status === 401) {
          if (afterLogin) throw Error();
          const expired =
            data.code === "SESSION_EXPIRED" ||
            (current && Date.now() >= Date.parse(current.absoluteExpiresAt));
          finish(
            expired
              ? "expired"
              : active.current || data.code === "SESSION_REVOKED"
                ? "revoked"
                : null,
          );
          return;
        }
        if (response.status === 204 && write) {
          finish("out");
          channel.postMessage("changed");
          return;
        }
        if (
          !response.ok ||
          !data?.csrfToken ||
          ![data.createdAt, data.idleExpiresAt, data.absoluteExpiresAt].every(
            (x) => Number.isFinite(Date.parse(x)),
          )
        )
          throw Error();
        if (Date.parse(data.idleExpiresAt) <= Date.now()) {
          finish("expired");
          return;
        }
        active.current = true;
        setSession(data);
        setNow(Date.now());
        setStatus("ready");
        if (write || afterLogin) {
          lastTouch.current = Date.now();
          if (afterLogin) setModal(null);
          channel.postMessage("changed");
        }
      } catch {
        if (seq !== generation.current) return;
        if (
          write &&
          current &&
          Date.parse(current.idleExpiresAt) > Date.now()
        ) {
          setError("Couldn’t confirm this action. Please try again.");
        } else {
          setSession(null);
          setModal(null);
          setStatus("failed");
        }
      } finally {
        if (write) {
          pending.current = false;
          setBusy(false);
        }
      }
    },
    [finish],
  );

  useEffect(() => {
    const sync = () => {
      if (active.current) void request();
    };
    const visible = () => {
      if (!document.hidden) sync();
    };
    const changed = () => void request();
    void request();
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", visible);
    channel.addEventListener("message", changed);
    const timer = setInterval(visible, 60000);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", visible);
      channel.removeEventListener("message", changed);
    };
  }, [request]);

  const idle = Date.parse(session?.idleExpiresAt || "");
  const absolute = Date.parse(session?.absoluteExpiresAt || "");
  const remaining = Math.ceil((Math.min(idle, absolute) - now) / 1000);
  const warning = remaining <= 120 && remaining > 0 && idle < absolute;
  const open = modal ?? (warning ? "warning" : null);
  useEffect(() => {
    if (!session) return;
    const tick = () => {
      const time = Date.now();
      setNow(time);
      if (time >= Math.min(idle, absolute)) {
        setStatus("checking");
        setSession(null);
        setModal(null);
        void request("session", session);
      }
    };
    const interaction = (e: Event) => {
      if (
        !e.isTrusted ||
        document.hidden ||
        open ||
        Date.now() - lastTouch.current < 60000 ||
        Date.now() >= idle - 120000
      )
        return;
      lastTouch.current = Date.now();
      void request("session/activity", session);
    };
    const interval = setInterval(tick, 1000);
    window.addEventListener("keydown", interaction);
    window.addEventListener("pointerdown", interaction);
    return () => {
      clearInterval(interval);
      window.removeEventListener("keydown", interaction);
      window.removeEventListener("pointerdown", interaction);
    };
  }, [session, open, request, idle, absolute]);
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  if (status === "checking")
    return (
      <div className="checking" role="status">
        Checking session…
      </div>
    );
  if (status === "failed")
    return (
      <div className="checking">
        Couldn’t verify your session.
        <button
          className="submit"
          onClick={() => {
            setStatus("checking");
            void request();
          }}
        >
          Retry
        </button>
      </div>
    );
  if (!session)
    return (
      <Login
        notice={notice}
        onLogin={() => {
          setStatus("checking");
          void request("session", undefined, true);
        }}
      />
    );
  const choose = (choice: Modal) => {
    if (menu.current) menu.current.open = false;
    setError("");
    setModal(choice);
  };
  const all = open === "all",
    expiring = open === "warning";
  const actions = (
    <>
      <button className="primary" onClick={() => choose("logout")}>
        Sign out
      </button>
      <button onClick={() => choose("all")}>
        <Icon kind="devices" />
        Sign out from all devices
      </button>
    </>
  );
  return (
    <div className="workspace">
      <header>
        <div>
          <button
            className="hamburger"
            aria-label="Open navigation"
            aria-expanded={expanded}
            onClick={() => expand(!expanded)}
          >
            ☰
          </button>
          <Logo />
          <nav
            aria-label="Owner navigation"
            className={expanded ? "expanded" : ""}
          >
            {[
              "Workspace",
              "Document Vault",
              "Document Processing",
              "Knowledge",
              "Knowledge Base",
              "Shared Links",
              "Resources",
              "Security Settings",
            ].map((label) => (
              <button
                key={label}
                aria-current={page === label ? "page" : undefined}
                onClick={() => {
                  setProcessingId(undefined);
                  setEntry(undefined);
                  setTarget({});
                  go(label);
                  expand(false);
                }}
              >
                {label}
              </button>
            ))}
          </nav>
          <details
            ref={menu}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget))
                e.currentTarget.open = false;
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") e.currentTarget.open = false;
            }}
          >
            <summary aria-label="Owner account">
              <b>O</b>
              <span>Owner</span>⌄
            </summary>
            <div className="account">
              <strong>Owner</strong>
              <p>Owner-only vault access</p>
              {actions}
            </div>
          </details>
        </div>
      </header>
      {page === "Document Vault" ? (
        <Vault
          openIndex={openIndex}
          knowledge={knowledge}
          csrf={session.csrfToken}
          refresh={() => void request()}
          process={(id) => {
            setProcessingId(id);
            go("Document Processing");
          }}
        />
      ) : page === "Knowledge Base" ? (
        <Retrieval
          csrf={session.csrfToken}
          refresh={() => void request()}
          target={target}
          navigate={go}
          knowledge={(id) => knowledge({ id: "", fact: id })}
        />
      ) : page === "Knowledge" ? (
        <Knowledge
          openIndex={openIndex}
          entry={entry}
          csrf={session.csrfToken}
          refresh={() => void request()}
          go={go}
          process={(id) => {
            setProcessingId(id);
            go("Document Processing");
          }}
        />
      ) : page === "Document Processing" ? (
        <Processing
          knowledge={knowledge}
          initial={processingId}
          csrf={session.csrfToken}
          refresh={() => void request()}
          go={go}
        />
      ) : page === "Resources" ? (
        <Resources csrf={session.csrfToken} refresh={() => void request()} />
      ) : page === "Shared Links" ? (
        <Links csrf={session.csrfToken} refresh={() => void request()} />
      ) : page === "Security Settings" ? (
        <Settings
          csrf={session.csrfToken}
          refresh={() => void request()}
          revoke={() => choose("all")}
          created={format(session.createdAt)}
          changed={(ok) => {
            finish(ok ? "updated" : "uncertain");
            channel.postMessage("changed");
          }}
        />
      ) : (
        <main>
          <div>
            <span className="active">Active session</span>
            <h1>Welcome back, Owner</h1>
            <p>You’re signed in to your private MySelf AI workspace.</p>
          </div>
          <article>
            <div className="cardTitle">
              <Icon kind="shield" />
              <div>
                <h2>Current owner session</h2>
                <p>Private browser session</p>
              </div>
            </div>
            <dl>
              <div>
                <dt>Signed-in time</dt>
                <dd>{format(session.createdAt)}</dd>
              </div>
              <div>
                <dt>Session expiration</dt>
                <dd>After 30 minutes of inactivity</dd>
                <small>
                  Sign in again by {format(session.absoluteExpiresAt)}
                </small>
              </div>
            </dl>
            <div className="actions">{actions}</div>
          </article>
          {error && !open && <div role="alert">{error}</div>}
          <Sensitive refresh={() => void request()} />
        </main>
      )}
      <dialog
        ref={dialog}
        aria-labelledby="title"
        aria-describedby="description"
        onCancel={(e) => {
          e.preventDefault();
          if (!busy && !expiring) choose(null);
        }}
      >
        <div className="cardTitle">
          <Icon kind={expiring ? "clock" : all ? "shield" : "exit"} />
          {expiring && (
            <span className="time">
              Time left{" "}
              <b>
                {String(Math.floor(remaining / 60)).padStart(2, "0")}:
                {String(remaining % 60).padStart(2, "0")}
              </b>
            </span>
          )}
        </div>
        <h2 id="title">
          {expiring
            ? "Your session is about to expire"
            : all
              ? "Sign out from all devices?"
              : "Sign out?"}
        </h2>
        <p id="description">
          {expiring
            ? "You have been inactive for a while. Your session will expire soon to protect your privacy."
            : all
              ? "This will end all active MySelf AI sessions, including your current session. You will need to sign in again."
              : "Are you sure you want to sign out of MySelf AI?"}
        </p>
        {error && <div role="alert">{error}</div>}
        <div className="actions">
          <button
            disabled={busy}
            onClick={() =>
              expiring ? request("logout", session) : choose(null)
            }
          >
            {expiring ? "Sign out" : "Cancel"}
          </button>
          <button
            disabled={busy}
            className={all ? "danger" : "primary"}
            onClick={() =>
              request(
                expiring
                  ? "session/activity"
                  : all
                    ? "sessions/revoke-all"
                    : "logout",
                session,
              )
            }
          >
            {busy
              ? "Please wait…"
              : expiring
                ? "Stay signed in"
                : all
                  ? "Sign out everywhere"
                  : "Sign out"}
          </button>
        </div>
      </dialog>
    </div>
  );
}

function Icon({ kind }: { kind: string }) {
  const paths: Record<string, string> = {
    shield: "M12 2 3 6v5q1 8 9 11 8-3 9-11V6z M8 12l3 3 5-6",
    devices: "M4 16V4h16v3M2 19h9M14 10h8v11h-8z",
    exit: "M10 3H4v18h6 M10 12h12m-5-5 5 5-5 5",
    clock: "M12 2a10 10 0 1 0 .1 0 M12 6v6l4 2",
  };
  return (
    <svg aria-hidden="true" className={kind} viewBox="0 0 24 24">
      <path d={paths[kind]} />
    </svg>
  );
}
