import { demoPublic } from "./demo-features";
import { demoLogin, demoApi, canReadDemoFile } from "./demo";
export type Role = "student" | "teacher" | "admin";
export const roles: Role[] = ["student", "teacher", "admin"];
export type User = {
  id: string;
  name: string;
  email: string;
  role: Role;
  email_verified?: boolean;
  is_hod?: boolean;
  is_active?: boolean;
};
export type Session = { token: string; user: User; demo?: boolean };
export type Fields = Record<string, string>;
export interface RecordItem {
  id: string;
  name?: string;
  email?: string;
  role?: string;
  created_at?: string;
  organization?: string;
  link?: string;
  issue_date?: string;
  expiry_date?: string;
  credential_id?: string;
  activity_status?: string;
  activity_points?: number;
  event_name?: string;
  type?: string;
  start_date?: string;
  end_date?: string;
  proof?: string;
  is_active?: boolean;
  is_hod?: boolean;
  day_limit?: number;
  event_types?: string[];
  thumbnail_url?: string;
  notes?: string;
  file_url?: string;
  file_name?: string;
  file_size?: number;
  file_type?: string;
  remark?: string;
  overridden_at?: string;
  can_override?: boolean;
  tags?: string[];
  flags?: string[];
  balance_warning?: boolean;
  verify_code?: string;
  is_public?: boolean;
  trust_level?: "Self-declared" | "Faculty-verified" | "Issuer-verified";
  verifier?: string;
  verified_at?: string;
  revoked_at?: string;
  revoke_reason?: string;
  file_hash?: string;
  status?: string;
  approver?: string;
  decided_at?: string;
  student?: string;
  mail_sent?: boolean;
  roll_number?: string;
  degree?: string;
  branch?: string;
  certificates?: number;
  requests?: number;
}
export type Point = { label: string; value: number; kind?: string };
export type Analytics = {
  daily: Point[];
  monthly: Point[];
  top: Point[];
  breakdown: Point[];
  active: number;
};
declare global {
  interface Window {
    CHQ_API_BASE?: string;
  }
}
export function session(allowExpired = false): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem("certrack.session") || "null");
    if (
      !s ||
      !roles.includes(s.user.role) ||
      (s.demo && !/^demo-\d+$/.test(s.user.id))
    )
      return null;
    const claims = JSON.parse(
      atob(s.token.split(".")[1].replaceAll("-", "+").replaceAll("_", "/")),
    );
    return (claims.exp * 1000 > Date.now() ||
      (allowExpired &&
        !s.demo &&
        claims.exp * 1000 > Date.now() - 30 * 86400000)) &&
      claims.id === s.user.id &&
      claims.role === s.user.role
      ? s
      : null;
  } catch {
    return null;
  }
}
export function storeSession(s: Session) {
  localStorage.setItem("certrack.session", JSON.stringify(s));
}
export function logout() {
  for (const key of Object.keys(localStorage))
    if (key.startsWith("certrack.cache.")) localStorage.removeItem(key);
  localStorage.removeItem("certrack.session");
}
class HttpError extends Error {}
async function remote<T>(
  path: string,
  method: string,
  body?: Fields | FormData,
  token?: string,
  retry = true,
): Promise<T> {
  const base =
    window.CHQ_API_BASE ||
    import.meta.env.VITE_API_BASE ||
    "http://" +
      (location.hostname === "127.0.0.1" ? "127.0.0.1" : "localhost") +
      ":3001/api";
  const response = await fetch(base.replace(/\/$/, "") + path, {
    method,
    headers: {
      ...(body && !(body instanceof FormData)
        ? { "Content-Type": "application/json" }
        : {}),
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    credentials: "include",
    body:
      body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  if (response.headers.get("X-CerTrack-Transport") === "offline")
    throw new TypeError("Local API unreachable");
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    if (token && response.status === 401 && retry) {
      const next = await refreshSession(token);
      return remote<T>(path, method, body, next.token, false);
    }
    if (token && response.status === 401) {
      logout();
      window.location.assign("/login");
    }
    throw new HttpError(
      error.error || "Request failed (" + response.status + ")",
    );
  }
  if (
    !response.headers.get("content-type")?.includes("application/json") &&
    response.status !== 204
  )
    return (await response.blob()) as T;
  return response.status === 204 ? (undefined as T) : response.json();
}
export async function login(body: Fields) {
  let result: Session;
  try {
    result = await remote("/auth/login", "POST", body);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    result = demoLogin(body);
  }
  storeSession(result);
  return result;
}
let refreshing: Promise<Session> | undefined;
export async function refreshSession(previous?: string): Promise<Session> {
  async function rotate() {
    const current = session();
    if (current && current.token !== previous) return current;
    try {
      const s = await remote<Session>("/auth/refresh", "POST");
      storeSession(s);
      return s;
    } catch (e) {
      if (e instanceof HttpError) {
        logout();
        if (!location.pathname.startsWith("/login")) location.assign("/login");
      }
      throw e;
    }
  }
  refreshing ??= (
    navigator.locks
      ? navigator.locks.request("certrack-refresh", rotate)
      : rotate()
  ).finally(() => {
    refreshing = undefined;
  });
  return refreshing;
}
export async function signOut(all = false) {
  try {
    if (!session(true)?.demo)
      await remote(
        all ? "/auth/logout-all" : "/auth/logout",
        "POST",
        undefined,
        all ? session(true)?.token : undefined,
      );
  } finally {
    logout();
  }
}
export async function api<T>(
  path: string,
  method = "GET",
  body?: Fields | FormData,
): Promise<T> {
  const s = session(true);
  if (path === "/institutes" || path === "/contact")
    return remote<T>(path, method, body);
  if (path.startsWith("/public/")) {
    if (s?.demo || !s) {
      try {
        return demoPublic(path) as T;
      } catch {
        /* The link may belong to a live account. */
      }
    }
    try {
      return await remote<T>(path, method, body);
    } catch (e) {
      if (e instanceof TypeError) return demoPublic(path) as T;
      throw e;
    }
  }
  if (
    path.startsWith("/auth/") &&
    !["/auth/resend", "/auth/logout-all"].includes(path)
  )
    return remote<T>(path, method, body);
  if (!s) throw new Error("Your session expired. Please log in again.");
  if (!s.demo && !navigator.onLine && method !== "GET")
    throw new Error("You’re offline. Reconnect before changing records.");
  if (s.demo) {
    if (path.startsWith("/demo-files/")) {
      if(!canReadDemoFile(s.user,path)) throw Error("Attachment unavailable");
      return (await import("./demo/files")).readFile(path) as Promise<T>;
    }
    if (body instanceof FormData) {
      if (path.startsWith("/admin/import/")) {
        const file = body.get("file");
        if (!(file instanceof File) || file.size > 5 * 1024 * 1024) throw Error("Choose a CSV under 5 MB.");
        return demoApi(s.user, path, method, {csv:await file.text()}) as T;
      }
      const { saveFiles, removeFiles } = await import("./demo/files");
      const { fields, paths } = await saveFiles(body);
      try {
        return demoApi(s.user, path, method, fields) as T;
      } catch (error) {
        await removeFiles(paths);
        throw error;
      }
    }
    return demoApi(s.user, path, method, body) as T;
  }
  const cacheable =
    method === "GET" &&
    /^\/(student\/(profile|certificates)|teacher\/profile)(\?|$)/.test(path);
  const cacheKey = "certrack.cache." + s.user.id + "." + path;
  try {
    const value = await remote<T>(path, method, body, s.token);
    if (cacheable) {
      try {
        localStorage.setItem(cacheKey, JSON.stringify(value));
      } catch {
        /* Storage may be full. */
      }
    }
    return value;
  } catch (e) {
    if (cacheable && e instanceof TypeError) {
      const cached = localStorage.getItem(cacheKey);
      if (cached) return JSON.parse(cached);
    }
    throw e;
  }
}
export function errorText(e: unknown) {
  return e instanceof Error ? e.message : "Please try again.";
}
