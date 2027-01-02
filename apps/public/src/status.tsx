import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  language,
  maxQuestion,
  type Evidence,
  type Language,
} from "../../../packages/contracts/src/public-chat";
import { ask } from "./ask";
import "material-symbols/outlined.css";
import "./status.css";

const suggestions = [
  ["person", "Tell me about your professional background."],
  ["code", "What are your core technical skills?"],
  ["deployed_code", "Explain your AI and RAG projects."],
  ["school", "Where did you complete your education?"],
  ["work_history", "Summarize your recent work experience."],
  ["translate", "మీ టెక్నికల్ స్కిల్స్ గురించి చెప్పండి."],
];
function icon(s: string) {
  return (
    <span aria-hidden="true" className="material-symbols-outlined">
      {s}
    </span>
  );
}
type Turn = {
  question: string;
  text: string;
  sources: Evidence[];
  failed?: boolean;
};
function Actions({ turn, retry }: { turn: Turn; retry?: () => void }) {
  const [copy, setCopy] = useState("Copy"),
    [vote, setVote] = useState("");
  return (
    <div className="actions">
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(turn.text);
            setCopy("Copied");
          } catch {
            setCopy("Copy failed");
          }
        }}
      >
        {icon("content_copy")}
        {copy}
      </button>
      {retry && <button onClick={retry}>{icon("refresh")}Regenerate</button>}
      {["thumb_up", "thumb_down"].map((v) => (
        <button
          key={v}
          aria-label={v === "thumb_up" ? "Helpful" : "Unhelpful"}
          aria-pressed={vote === v}
          onClick={() => setVote(vote === v ? "" : v)}
        >
          {icon(v)}
        </button>
      ))}
    </div>
  );
}
function App() {
  const [turns, setTurns] = useState<Turn[]>([]),
    [draft, setDraft] = useState(""),
    [lang, setLang] = useState("auto"),
    [busy, setBusy] = useState(false),
    [offline, setOffline] = useState(!navigator.onLine),
    [wait, setWait] = useState(0);
  const [modal, show] = useState<"privacy" | "new" | Evidence | null>(null);
  const dialog = useRef<HTMLDialogElement>(null),
    list = useRef<HTMLElement>(null),
    active = useRef<AbortController | null>(null);
  function reset() {
    active.current?.abort("reset");
    setTurns([]);
    setDraft("");
    setBusy(false);
    show(null);
  }
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    window.addEventListener("pagehide", reset);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      window.removeEventListener("pagehide", reset);
    };
  }, []);
  useEffect(() => {
    if (wait) {
      const timer = setTimeout(() => setWait(wait - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [wait]);
  useEffect(() => {
    if (modal) dialog.current?.showModal();
    else dialog.current?.close();
  }, [modal]);
  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns]);
  const disabled = busy || offline || wait > 0;
  async function send(value: string, replace = false) {
    const question = value.trim();
    if (!question || disabled || value.length > maxQuestion) return;
    const controller = new AbortController(),
      { signal } = controller;
    active.current = controller;
    const history = replace ? turns.slice(0, -1) : turns;
    const update = (text: string, sources: Evidence[] = [], failed = false) => {
      if (!signal.aborted)
        setTurns([...history, { question, text, sources, failed }]);
    };
    setBusy(true);
    if (!replace) setDraft("");
    update("");
    const timeout = setTimeout(() => controller.abort("timeout"), 40000);
    try {
      const answer = await ask(
        question,
        lang === "auto" ? language(question) : (lang as Language),
        signal,
      );
      clearTimeout(timeout);
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const words = answer.text.split(/(?<=\s)/u);
        for (
          let i = 3;
          i < words.length && !signal.aborted;
          i += Math.ceil(words.length / 30)
        ) {
          update(words.slice(0, i).join(""));
          await new Promise((r) => setTimeout(r, 35));
        }
      }
      update(answer.text, answer.sources);
    } catch (error) {
      if (error instanceof Response && error.status === 429) {
        setWait(Number(error.headers.get("Retry-After")) || 60);
        update(
          "Request limit reached. Please wait before trying again.",
          [],
          true,
        );
      } else
        update(
          error instanceof Response && error.status === 409
            ? "Public sources changed. Please try again."
            : "The assistant is temporarily unavailable. Please try again.",
          [],
          true,
        );
    } finally {
      clearTimeout(timeout);
      if (signal.aborted && signal.reason !== "reset")
        setTurns([
          ...history,
          {
            question,
            text:
              signal.reason === "timeout"
                ? "The request timed out."
                : "Response stopped.",
            sources: [],
            failed: true,
          },
        ]);
      if (active.current === controller) setBusy(false);
    }
  }
  return (
    <>
      <header>
        <div className="bar">
          <strong>
            <b>{icon("hexagon")}</b>MySelf AI
          </strong>
          <span className="pill">
            Public<span> Assistant</span>
          </span>
          <nav>
            <select
              aria-label="Answer language"
              title="Auto (EN / తెలుగు)"
              value={lang}
              onChange={(e) => setLang(e.target.value)}
            >
              <option value="auto">Auto</option>
              <option value="en">English</option>
              <option value="te">తెలుగు</option>
              <option value="roman">Roman Telugu</option>
            </select>
            <button aria-label="Privacy" onClick={() => show("privacy")}>
              {icon("shield")}
            </button>
            <button aria-label="New Chat" onClick={() => show("new")}>
              {icon("add_comment")}
              <span>New Chat</span>
            </button>
          </nav>
        </div>
      </header>
      <main ref={list}>
        {!turns.length ? (
          <section className="intro">
            <small>{icon("auto_awesome")}Public AI Assistant</small>
            <h1>Hi, I’m MySelf AI.</h1>
            <p>
              Ask a general question or explore my published background, skills,
              education and projects.
            </p>
            <strong>Ask in English, తెలుగు or a mix of both.</strong>
            <div className="grid">
              {suggestions.map(([symbol, q]) => (
                <button key={q} disabled={disabled} onClick={() => send(q)}>
                  {icon(symbol)}
                  {q}
                </button>
              ))}
            </div>
          </section>
        ) : (
          <section role="log" aria-busy={busy}>
            {turns.map((t, i) => {
              const last = i === turns.length - 1;
              const retry = () => send(t.question, true);
              return (
                <article key={i}>
                  <div className="question">{t.question}</div>
                  <strong>{icon("auto_awesome")} MySelf AI</strong>
                  <p>{t.text || "Thinking…"}</p>
                  {t.sources.length > 0 && (
                    <div className="sources">
                      Sources ({t.sources.length}){" "}
                      {t.sources.map((s, j) => (
                        <button key={s.reference} onClick={() => show(s)}>
                          {icon("description")}
                          {j + 1}. {s.label}
                        </button>
                      ))}
                    </div>
                  )}
                  {(!last || !busy) &&
                    (t.failed ? (
                      last && (
                        <button disabled={disabled} onClick={retry}>
                          Try again
                        </button>
                      )
                    ) : (
                      <Actions
                        turn={t}
                        retry={last && !disabled ? retry : undefined}
                      />
                    ))}
                </article>
              );
            })}
          </section>
        )}
      </main>
      <footer>
        {(offline || wait > 0 || draft.length > maxQuestion) && (
          <div role="alert">
            {offline
              ? "You’re offline. Reconnect to continue."
              : wait
                ? "Try again in " + wait + "s."
                : "Please shorten your message to 500 characters."}
          </div>
        )}
        <div className="composer">
          <textarea
            aria-label="Ask a question"
            rows={1}
            value={draft}
            placeholder="Ask me anything…"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                send(draft);
              }
            }}
          />
          {draft.length >= 400 && (
            <span>
              {draft.length}/{maxQuestion}
            </span>
          )}
          {busy ? (
            <button aria-label="Stop" onClick={() => active.current?.abort()}>
              {icon("stop")}
            </button>
          ) : (
            <button
              aria-label="Send"
              disabled={disabled || !draft.trim() || draft.length > maxQuestion}
              onClick={() => send(draft)}
            >
              {icon("arrow_upward")}
            </button>
          )}
        </div>
        <div className="notice">
          <span>
            General questions go to OpenRouter. Avoid sensitive details and
            verify important answers.
          </span>
          <span>Chat history stays in this tab.</span>
        </div>
      </footer>
      <dialog
        ref={dialog}
        onCancel={() => show(null)}
        aria-labelledby="heading"
        className={typeof modal === "object" && modal ? "drawer" : ""}
      >
        <button aria-label="Close" onClick={() => show(null)}>
          {icon("close")}
        </button>
        {modal === "new" ? (
          <>
            <h2 id="heading">Start a new chat?</h2>
            <p>
              This will clear your temporary conversation. You can’t recover it.
            </p>
            <button onClick={() => show(null)}>Cancel</button>{" "}
            <button className="primary" onClick={reset}>
              Start new chat
            </button>
          </>
        ) : modal === "privacy" ? (
          <>
            <h2 id="heading">Privacy &amp; public access</h2>
            <p>
              General questions go to OpenRouter and its model providers with
              your language choice. Profile matches use approved public excerpts
              and labels. Previous messages and feedback are not sent.
            </p>
            <p>
              Sources remain in their original language. Avoid entering
              sensitive information. Refresh or start a new chat to clear this
              conversation.
            </p>
          </>
        ) : (
          modal && (
            <>
              <h2 id="heading">Source details</h2>
              <small>Approved public source</small>
              <h3>{modal.label}</h3>
              <p>{modal.excerpt}</p>
            </>
          )
        )}
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
