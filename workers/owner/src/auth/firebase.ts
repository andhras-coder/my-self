import { createRemoteJWKSet, jwtVerify } from "jose";

const keys = createRemoteJWKSet(
  new URL(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
  ),
);

export async function authenticate(
  email: string,
  password: string,
  project: string,
  key: string,
) {
  const result = await fetch(
    "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" +
      encodeURIComponent(key),
    {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    },
  );
  const data = (await result.json()) as {
    idToken?: string;
    localId?: string;
    error?: { message?: string };
  };
  if (!result.ok) {
    if (
      [
        "INVALID_LOGIN_CREDENTIALS",
        "INVALID_PASSWORD",
        "EMAIL_NOT_FOUND",
        "USER_DISABLED",
        "INVALID_EMAIL",
      ].includes(data.error?.message ?? "")
    )
      return null;
    throw Error("Authentication unavailable");
  }
  if (!data.idToken) throw Error("Missing token");
  const { payload } = await jwtVerify(data.idToken, keys, {
    algorithms: ["RS256"],
    issuer: "https://securetoken.google.com/" + project,
    audience: project,
    requiredClaims: ["exp", "iat", "auth_time", "sub"],
    maxTokenAge: "5m",
  });
  const provider = payload.firebase as
    { sign_in_provider?: string } | undefined;
  if (
    typeof payload.auth_time !== "number" ||
    payload.auth_time > Date.now() / 1000 ||
    provider?.sign_in_provider !== "password" ||
    payload.sub !== data.localId
  )
    return null;
  return payload.sub;
}
