import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "./status.css";

function Status() {
  const [state, set] = useState<"checking" | "paused" | "limited" | "ready">(
    "checking",
  );
  const [until, delay] = useState(0),
    [now, tick] = useState(Date.now);
  const remaining = Math.max(0, Math.ceil((until - now) / 1000));
  async function check() {
    set("checking");
    try {
      const r = await fetch("/api/v1/public/status", {
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      });
      if (r.status === 429) {
        const seconds = Number(r.headers.get("Retry-After"));
        const time = Date.now();
        tick(time);
        delay(
          time + (Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0),
        );
        set("limited");
      } else
        set(r.ok && (await r.json()).available === true ? "ready" : "paused");
    } catch {
      set("paused");
    }
  }
  useEffect(() => {
    void check();
  }, []);
  useEffect(() => {
    if (!until) return;
    const id = setInterval(() => {
      tick(Date.now());
      if (Date.now() >= until) clearInterval(id);
    }, 500);
    return () => clearInterval(id);
  }, [until]);
  return (
    <>
      <header>
        <div>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m12 2 8.5 5v10L12 22l-8.5-5V7z M12 7l4.4 2.5v5L12 17l-4.4-2.5v-5z" />
          </svg>
          MySelf AI
        </div>
        <span>Public Assistant</span>
      </header>
      <main>
        <article>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <path
              d={
                state === "limited"
                  ? "M12 6v6l4 2"
                  : state === "ready"
                    ? "M7 12l3 3 7-7"
                    : "M9 8v8m6-8v8"
              }
            />
          </svg>
          <div role="status">
            <h1>
              {
                {
                  checking: "Checking availability…",
                  limited: "Please wait a moment",
                  paused: "AI is temporarily unavailable",
                  ready: "AI is available",
                }[state]
              }
            </h1>
            <p>
              {
                {
                  checking: "This should only take a moment.",
                  limited:
                    "Too many requests have been received. Please try again shortly.",
                  paused:
                    "Please try again later. Thank you for your patience.",
                  ready: "Availability was confirmed just now.",
                }[state]
              }
            </p>
          </div>
          {remaining > 0 && (
            <strong>
              Available again in {Math.floor(remaining / 60)}:
              {String(remaining % 60).padStart(2, "0")}
            </strong>
          )}
          <button
            disabled={state === "checking" || remaining > 0}
            onClick={check}
          >
            {state === "limited" ? "Retry" : "Check availability"}
          </button>
        </article>
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<Status />);
