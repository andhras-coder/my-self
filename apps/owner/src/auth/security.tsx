import { useEffect, useState, type FormEvent } from "react";
import { Download, type Item } from "../../../shared/resources";

export function Recovery({ back }: { back: () => void }) {
  const [steps, set] = useState<string[]>([]);
  const [error, fail] = useState(false);
  useEffect(() => {
    fetch("/api/v1/owner/auth/recovery-policy")
      .then(async (r) => {
        if (!r.ok) throw Error();
        set((await r.json()).steps);
      })
      .catch(() => fail(true));
  }, []);
  return (
    <article className="recovery">
      <h2>Account recovery guidance</h2>
      <p>
        Recovery requires administrator access. Never share passwords, reset
        links or recovery credentials.
      </p>
      {error ? (
        <p role="alert">Guidance unavailable. Please try again later.</p>
      ) : (
        <ol>
          {steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      )}
      <button className="primary" onClick={back}>
        Back
      </button>
    </article>
  );
}

export function Sensitive({ refresh }: { refresh: () => void }) {
  const [items, set] = useState<Item[]>([]),
    [error, fail] = useState(false);
  useEffect(() => {
    fetch("/api/v1/owner/resources")
      .then(async (r) => {
        if (r.status === 401) refresh();
        if (!r.ok) throw Error();
        set(
          (await r.json()).filter(
            (x: Item) => x.private && x.kind === "DOCUMENT",
          ),
        );
      })
      .catch(() => fail(true));
  }, []);
  return (
    <>
      {error && <p role="alert">Documents unavailable.</p>}
      {items.map((r) => (
        <article key={r.id} className="m01">
          <div className="row">
            <div>
              <span className="pill">Private · Owner only</span>
              <h2>{r.name}</h2>
              <p>Original · {r.size} bytes · Development sample</p>
            </div>
            <Download item={r} role="owner" onDenied={refresh} />
          </div>
          <div className="notice">
            This private identity document cannot be shared with visitors.
          </div>
        </article>
      ))}
    </>
  );
}
type SettingsProps = {
  csrf: string;
  changed: (success: boolean) => void;
  refresh: () => void;
  revoke: () => void;
  created: string;
};
export function Settings(props: SettingsProps) {
  const [page, go] = useState("settings");
  return (
    <main className="m01 narrow">
      {page === "recovery" ? (
        <Recovery back={() => go("settings")} />
      ) : page === "change" ? (
        <Password {...props} back={() => go("settings")} />
      ) : (
        <>
          <div>
            <h1>Security Settings</h1>
            <p>
              Manage your owner credentials, active sessions and vault access.
            </p>
          </div>
          <article className="row">
            <div>
              <h2>Owner password</h2>
              <p>Email and password authentication · Single owner</p>
            </div>
            <button className="primary" onClick={() => go("change")}>
              Change password
            </button>
          </article>
          <article>
            <div className="row">
              <h2>Active sessions</h2>
              <button onClick={props.revoke}>Sign out from all devices</button>
            </div>
            <div className="pick">
              <span className="pill Active">Active now</span>Current browser ·
              Signed in {props.created}
            </div>
            <p>30 minutes of inactivity · 8 hours maximum</p>
          </article>
          <article>
            <h2>Sensitive document access</h2>
            <p>
              Only a signed-in owner can download private originals. Identity
              documents cannot be shared.
            </p>
          </article>
          <article>
            <h2>Account recovery policy</h2>
            <p>
              Follow the administrator recovery procedure if you lose access.
            </p>
            <button className="text" onClick={() => go("recovery")}>
              View recovery guidance →
            </button>
          </article>
        </>
      )}
    </main>
  );
}

function Secret({
  label,
  name,
  update,
}: {
  label: string;
  name: string;
  update?: (s: string) => void;
}) {
  const [shown, show] = useState(false);
  return (
    <div>
      <label htmlFor={name}>{label}</label>
      <div className="field">
        <input
          id={name}
          name={name}
          type={shown ? "text" : "password"}
          required
          autoComplete={
            name === "currentPassword" ? "current-password" : "new-password"
          }
          maxLength={name === "currentPassword" ? 4096 : 128}
          onChange={(e) => update?.(e.target.value)}
        />
        <button
          type="button"
          aria-label={(shown ? "Hide " : "Show ") + label}
          onClick={() => show(!shown)}
        >
          {shown ? "Hide" : "Show"}
        </button>
      </div>
    </div>
  );
}
function Password({
  csrf,
  changed,
  refresh,
  back,
}: SettingsProps & { back: () => void }) {
  const [length, setLength] = useState(0),
    [busy, setBusy] = useState(false),
    [error, fail] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      data = new FormData(form);
    const email = data.get("email"),
      currentPassword = data.get("currentPassword"),
      newPassword = data.get("newPassword");
    if (newPassword !== data.get("confirm"))
      return fail("Passwords do not match.");
    if (currentPassword === newPassword)
      return fail("Choose a different password.");
    setBusy(true);
    fail("");
    try {
      const res = await fetch("/api/v1/owner/auth/password/change", {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
        body: JSON.stringify({ email, currentPassword, newPassword }),
      });
      if (res.status === 204) {
        form.reset();
        changed(true);
      } else if (res.status === 401) refresh();
      else if (res.status === 403)
        fail("Check your email and current password.");
      else if (res.status === 429)
        fail("Too many attempts. Wait a minute and try again.");
      else if (res.status === 400)
        fail("Choose a new password of 15–128 characters.");
      else changed(false);
    } catch {
      changed(false);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div>
        <button className="text" onClick={back} disabled={busy}>
          ← Security Settings
        </button>
        <h1>Change password</h1>
        <p>Use a unique passphrase for your Firebase owner account.</p>
      </div>
      <article>
        <form method="post" onSubmit={submit}>
          <label>
            Owner email
            <input type="email" name="email" autoComplete="username" required />
          </label>
          <Secret name="currentPassword" label="Current password" />
          <Secret
            name="newPassword"
            label="New password"
            update={(s) => setLength(Array.from(s).length)}
          />
          <div>
            <meter
              min={0}
              max={15}
              value={Math.min(length, 15)}
              aria-label="Password length"
            />{" "}
            {length >= 15 ? "Minimum length met" : "At least 15 characters"}
          </div>
          <Secret name="confirm" label="Confirm new password" />
          <div className="notice">
            This changes your real Firebase password and signs you out of all
            MySelf AI sessions, including this one.
          </div>
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button type="button" disabled={busy} onClick={back}>
              Cancel
            </button>
            <button className="primary" disabled={busy || length < 15}>
              {busy ? "Updating…" : "Update password"}
            </button>
          </div>
        </form>
      </article>
    </>
  );
}
