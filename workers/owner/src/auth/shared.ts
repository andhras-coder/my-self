export interface Env {
  CONTROL_DB: D1Database;
  OWNER_ORIGIN: string;
  OWNER_FIREBASE_UID: string;
  FIREBASE_PROJECT_ID: string;
  FIREBASE_API_KEY: string;
  OWNER_SESSION_HMAC_SECRET: string;
  OWNER_CSRF_SECRET: string;
}

export async function digest(secret: string, value: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", key, encoder.encode(value));
}

export function responseTools() {
  const headers = new Headers({
    "Cache-Control": "no-store",
    "X-Request-ID": crypto.randomUUID(),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  });
  function fail(status: number, code: string) {
    headers.set("Content-Type", "application/problem+json");
    const titles: Record<number, string> = {
      400: "Bad Request",
      401: "Unauthorized",
      403: "Forbidden",
      404: "Not Found",
      405: "Method Not Allowed",
      413: "Content Too Large",
      415: "Unsupported Media Type",
      429: "Too Many Requests",
      503: "Service Unavailable",
    };
    return Response.json(
      { type: "about:blank", title: titles[status], status, code },
      { status, headers },
    );
  }
  return { headers, fail };
}
