import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import pino from "pino-http";
import rateLimit from "express-rate-limit";
import * as Sentry from "@sentry/node";
import { z } from "zod";
import { pool, transaction } from "./db.js";
import { hashToken, newToken, accountMail } from "./mailer.js";
export const monitor = Sentry;
const cookie = "certrack_refresh";
const options = {
  httpOnly: true,
  sameSite: "strict",
  secure:
    process.env.NODE_ENV === "production" ||
    process.env.COOKIE_SECURE !== "false",
  path: "/api/auth",
};
const body = z.record(z.string().max(64), z.string().max(16000));
const query = z
  .object({
    page: z.coerce.number().int().positive().max(1000000).optional(),
    limit: z.coerce.number().int().positive().optional(),
    q: z.string().max(200).optional(),
    date: z.union([z.iso.date(), z.literal("")]).optional(),
    from: z.union([z.iso.date(), z.literal("")]).optional(),
    to: z.union([z.iso.date(), z.literal("")]).optional(),
  })
  .catchall(z.string().max(250));
export function validate(req, res, next) {
  if (
    !query.safeParse(req.query).success ||
    !body.safeParse(req.body || {}).success
  )
    return res.status(400).json({ error: "Invalid request fields or filters" });
  next();
}
export function security(app) {
  app.use(
    helmet(),
    cookieParser(),
    pino({
      autoLogging: process.env.NODE_ENV !== "test",
      serializers: {
        req: (r) => ({
          method: r.method,
          path: r.url
            ?.split("?")[0]
            ?.replace(/(verify|reset)\/[\w-]+/g, "$1/[redacted]"),
        }),
        res: (r) => ({ status: r.statusCode }),
      },
    }),
  );
  if (process.env.SENTRY_DSN)
    Sentry.init({ dsn: process.env.SENTRY_DSN, sendDefaultPii: false });
  const limiter = (limit, windowMs = 900000) =>
    rateLimit({
      limit,
      windowMs,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      message: { error: "Too many attempts. Try again later." },
    });
  app.use(
    ["/api/auth/signup", "/api/auth/forgot", "/api/auth/reset"],
    limiter(20),
  );
  const uploads = limiter(40);
  app.use(
    [
      "/api/student/requests",
      "/api/student/certificates",
      "/api/student/claims",
      "/api/admin/import",
    ],
    (req, res, next) =>
      req.method === "POST" && req.is("multipart/form-data")
        ? uploads(req, res, next)
        : next(),
  );
}
async function issue(db, user, family = randomUUID()) {
  const refresh = newToken();
  await db.query(
    "INSERT INTO refresh_tokens(token_hash,user_id,family,expires_at) VALUES($1,$2,$3,now()+interval '30 days')",
    [hashToken(refresh), user.id, family],
  );
  return {
    refresh,
    user,
    token: jwt.sign(
      { id: user.id, email: user.email, name: user.name, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: 900, algorithm: "HS256" },
    ),
  };
}
function deliver(res, { refresh, ...session }) {
  res.cookie(cookie, refresh, { ...options, maxAge: 30 * 86400000 });
  res.set("Cache-Control", "no-store").json(session);
}
export async function beginSession(res, user) {
  deliver(res, await issue(pool, user));
}
export function installSessions(api, { route, auth, fail }) {
  api.get("/account", auth(), (req, res) => res.json(req.user));
  api.post(
    "/auth/refresh",
    route(async (req, res) => {
      const hash = hashToken(req.cookies[cookie] || "");
      const result = await transaction(async (db) => {
        const {
          rows: [r],
        } = await db.query(
          "SELECT * FROM refresh_tokens WHERE token_hash=$1 FOR UPDATE",
          [hash],
        );
        if (!r) return null;
        if (r.revoked_at) {
          await db.query(
            "UPDATE refresh_tokens SET revoked_at=coalesce(revoked_at,now()) WHERE family=$1",
            [r.family],
          );
          return null;
        }
        const {
          rows: [user],
        } = await db.query(
          "SELECT id,email,role,name,email_verified FROM users WHERE id=$1 AND is_active",
          [r.user_id],
        );
        if (!user || r.expires_at <= new Date()) return null;
        await db.query(
          "UPDATE refresh_tokens SET revoked_at=now() WHERE token_hash=$1",
          [hash],
        );
        return issue(db, user, r.family);
      });
      if (!result) {
        res.clearCookie(cookie, options);
        fail(401, "Session ended. Please log in again.");
      }
      deliver(res, result);
    }),
  );
  api.post(
    "/auth/logout",
    route(async (req, res) => {
      await pool.query(
        "UPDATE refresh_tokens SET revoked_at=now() WHERE token_hash=$1",
        [hashToken(req.cookies[cookie] || "")],
      );
      res.clearCookie(cookie, options).sendStatus(204);
    }),
  );
  api.post(
    "/auth/logout-all",
    auth(),
    route(async (req, res) => {
      await pool.query(
        "UPDATE refresh_tokens SET revoked_at=now() WHERE user_id=$1",
        [req.user.id],
      );
      res.clearCookie(cookie, options).sendStatus(204);
    }),
  );
  api.post(
    "/auth/verify",
    route(async (req, res) => {
      await transaction(async (db) => {
        const {
          rows: [r],
        } = await db.query(
          "DELETE FROM account_tokens WHERE token_hash=$1 AND purpose='verify' AND expires_at>now() RETURNING user_id",
          [hashToken(req.body.token || "")],
        );
        if (!r) fail(400, "Verification link is invalid or expired");
        await db.query("UPDATE users SET email_verified=true WHERE id=$1", [
          r.user_id,
        ]);
        await db.query(
          "DELETE FROM account_tokens WHERE user_id=$1 AND purpose='verify'",
          [r.user_id],
        );
      });
      res.sendStatus(204);
    }),
  );
  api.post(
    "/auth/resend",
    auth(),
    rateLimit({
      limit: 1,
      windowMs: 60000,
      keyGenerator: (req) => req.user.id,
      validate: false,
      message: { error: "Wait one minute before resending." },
    }),
    route(async (req, res) => {
      if (!req.user.email_verified && !(await accountMail(req.user, "verify")))
        fail(503, "Email delivery unavailable");
      res.sendStatus(204);
    }),
  );
}
