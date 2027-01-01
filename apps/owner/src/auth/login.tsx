import { Recovery } from "./security";
import { useState, useEffect, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import "./login.css";
import { SessionApp, type Notice } from "./session";

function Logo() {
  return (
    <div className="logo">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="m12 2 8.5 5v10L12 22l-8.5-5V7z M12 7l4.4 2.5v5L12 17l-4.4-2.5v-5z" />
        <circle cx="12" cy="12" r="1" />
      </svg>
      MySelf AI
    </div>
  );
}
function Login({ onLogin, notice }: { onLogin: () => void; notice: Notice }) {
  const [recover, toggle] = useState(false);
  const [visible, show] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || wait) return;
    const form = e.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError("");
    show(false);
    try {
      const response = await fetch("/api/v1/owner/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: data.get("email"),
          password: data.get("password"),
        }),
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      });
      if (response.status === 200 && (await response.json()).csrfToken) {
        form.reset();
        onLogin();
      } else if (response.status === 429)
        setWait(Math.max(1, Number(response.headers.get("Retry-After")) || 60));
      else if (response.status === 401)
        setError("Email or password is incorrect. Please try again.");
      else setError("Sign-in is unavailable. Please try again later.");
    } catch {
      setError(
        "Couldn’t reach the sign-in service. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main>
      <aside>
        <Logo />
        <div className="art" />
        <div>
          <strong>
            Your private intelligence and encrypted document vault.
          </strong>
          <p>One place for your documents and personal AI assistant.</p>
        </div>
      </aside>
      <section>
        <div className="panel">
          <Logo />
          <span className="badge">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 2 4 5v6q0 7 8 11 8-4 8-11V5z M12 10v5" />
              <circle cx="12" cy="10" r="2" />
            </svg>
            Owner-only access
          </span>
          {recover ? (
            <Recovery back={() => toggle(false)} />
          ) : (
            <>
              <h1>Welcome back</h1>
              <p>
                Sign in with your owner credentials to unlock your personal
                vault.
              </p>
              {notice === "updated" ? (
                <div role="status" className="notice updated">
                  <strong>Password updated successfully</strong>All previous
                  sessions have ended. Sign in with your new password.
                </div>
              ) : notice === "uncertain" ? (
                <div className="notice expired" role="alert">
                  Password change unconfirmed. Check your account and sign in
                  again.
                </div>
              ) : (
                notice && (
                  <div className={"notice " + notice} role="status">
                    <strong>
                      {notice === "expired"
                        ? "Session expired"
                        : "You’ve been signed out"}
                    </strong>
                    {notice === "expired"
                      ? "Your session has expired for security reasons. Please sign in again to continue."
                      : notice === "revoked"
                        ? "Your session has been revoked. Please sign in again to access your workspace."
                        : "Sign in again to access your workspace."}
                  </div>
                )
              )}
              <form method="post" onSubmit={submit}>
                <label>
                  Email address
                  <input
                    name="email"
                    type="email"
                    placeholder="owner@myself.ai"
                    autoComplete="username"
                    required
                    maxLength={254}
                    readOnly={busy}
                  />
                </label>
                <div>
                  <label htmlFor="password">Password</label>
                  <div className="field">
                    <input
                      id="password"
                      name="password"
                      type={visible ? "text" : "password"}
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      required
                      readOnly={busy}
                    />
                    <button
                      type="button"
                      aria-label={visible ? "Hide password" : "Show password"}
                      onClick={() => show(!visible)}
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M2 12Q12-2 22 12 12 26 2 12Z" />
                        <circle cx="12" cy="12" r="3" />
                        {visible && <path d="M3 3l18 18" />}
                      </svg>
                    </button>
                  </div>
                </div>
                {(error || wait > 0) && (
                  <div role="alert">
                    {wait
                      ? "Too many login attempts. Please wait before trying again."
                      : error}
                  </div>
                )}
                <button className="submit" disabled={busy || wait > 0}>
                  {busy
                    ? "Signing in…"
                    : wait
                      ? "Try again in " + wait + "s"
                      : "Sign In"}
                </button>
              </form>

              <button className="recovery-link" onClick={() => toggle(true)}>
                Account recovery guidance
              </button>
            </>
          )}
          <footer>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="5" y="10" width="14" height="12" rx="2" />
              <path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v3" />
            </svg>
            Single-owner private workspace
          </footer>
        </div>
      </section>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <SessionApp Login={Login} Logo={Logo} />,
);
