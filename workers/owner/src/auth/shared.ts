import type { GrantEnv } from "../../../shared/access.ts";
export interface Env extends GrantEnv {
  VAULT?: {
    handle(req: Request, path: string, hash: ArrayBuffer): Promise<Response>;
    holds(): { held: number; heldCount: number; staging: number };
  };
  PUBLIC_DB?: D1Database;
  LOCAL_SAMPLES?: boolean;
  GRANT_LABEL_KEY: string;
  CONTROL_DB: D1Database;
  OWNER_ORIGIN: string;
  OWNER_FIREBASE_UID: string;
  FIREBASE_PROJECT_ID: string;
  FIREBASE_API_KEY: string;
  OWNER_SESSION_HMAC_SECRET: string;
  OWNER_CSRF_SECRET: string;
}

export { digest, responseTools } from "../../../shared/http.ts";
