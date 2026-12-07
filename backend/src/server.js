import { installLanding } from './landing.js';
import { installPassport } from "./passport.js";
import { installShowcase, importFeed } from "./showcase.js";
import {
  security,
  installSessions,
  validate,
  beginSession,
  monitor,
} from "./security.js";
import { installTools } from "./tools.js";
import cron from "node-cron";
import { expiryReminders, installConvenience } from "./convenience.js";
import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import rateLimit from "express-rate-limit";
import { pool, transaction, logEvent } from "./db.js";
import { installAdmin } from "./stats.js";

import { upload, readStored } from "./storage.js";
import { accountMail, hashToken } from "./mailer.js";
import {
  audit,
  createRecord,
  decision,
  visible,
  recordActivity,
  flushMail,
} from "./workflow.js";
export const app = express();
const secret = process.env.JWT_SECRET;
if (!secret || secret.length < 32)
  throw new Error("Set JWT_SECRET to at least 32 random characters");
const origin = process.env.FRONTEND_URL || "http://localhost:5173";
if (process.env.NODE_ENV === "production") {
  if (!origin.startsWith("https://"))
    throw new Error("FRONTEND_URL must use HTTPS");
  app.set("trust proxy", "loopback");
  app.use((req, res, next) =>
    req.secure ? next() : res.status(403).json({ error: "HTTPS required" }),
  );
}
security(app);
app.disable("x-powered-by");
app.use(cors({ origin, credentials: true }), express.json({ limit: "64kb" }));
const api = express.Router();
app.use("/api", validate, api);
const roles = ["student", "teacher", "admin"];
export const route = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res)).catch(next);
export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
export function field(body, key, required = false) {
  const value = body?.[key];
  if (value != null && typeof value !== "string") fail(400, "Invalid " + key);
  const result = value?.trim() || "";
  if (required && !result) fail(400, key.replaceAll("_", " ") + " is required");
  return result;
}
function date(body, key, required = false) {
  const value = field(body, key, required);
  if (!value) return null;
  const parsed = new Date(value + "T00:00:00Z");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    isNaN(parsed) ||
    parsed.toISOString().slice(0, 10) !== value
  )
    fail(400, "Invalid " + key);
  return value;
}
function auth(role) {
  return async (req, res, next) => {
    try {
      const claims = jwt.verify(
        (req.headers.authorization || "").replace(/^Bearer /, ""),
        secret,
        { algorithms: ["HS256"] },
      );
      const {
        rows: [account],
      } = await pool.query(
        "SELECT id,email,role,name,email_verified,is_active FROM users WHERE id=$1",
        [claims.id],
      );
      if (!account?.is_active)
        return res.status(401).json({ error: "Account unavailable" });
      if (role && account.role !== role)
        return res.status(403).json({ error: "Role does not have access" });
      req.user = account;
      res.set("Cache-Control", "private, no-store");
      next();
    } catch {
      res.status(401).json({ error: "Please log in again" });
    }
  };
}
api.get(
  "/health",
  route(async (req, res) => {
    await pool.query("SELECT 1");
    res.json({ status: "ok" });
  }),
);
api.post(
  "/auth/signup",
  route(async (req, res) => {
    const name = field(req.body, "name", true),
      email = field(req.body, "email", true).toLowerCase(),
      role = field(req.body, "role", true);
    const password = req.body.password;
    if (
      !roles.includes(role) ||
      !/^\S+@\S+\.\S+$/.test(email) ||
      typeof password !== "string" ||
      !password.trim() ||
      Buffer.byteLength(password) > 72
    )
      fail(400, "Check your email, role and password (up to 72 bytes)");
    const hash = await bcrypt.hash(password, 12);
    const user = await transaction(async (db) => {
      const {
        rows: [user],
      } = await db.query(
        "INSERT INTO users(name,email,role,password_hash) VALUES($1,$2,$3,$4) RETURNING id,name,email,role",
        [name, email, role, hash],
      );
      if (role !== "admin")
        await db.query(
          "INSERT INTO " +
            (role === "student" ? "student_profiles" : "teacher_profiles") +
            "(user_id) VALUES($1)",
          [user.id],
        );
      await logEvent(db, user.id, "signup");
      return user;
    });
    void accountMail(user, "verify").catch(() =>
      console.warn("Verification delivery unavailable"),
    );
    res.status(201).json(user);
  }),
);
api.post(
  "/auth/login",
  rateLimit({
    windowMs: 900000,
    limit: 5,
    skipSuccessfulRequests: true,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many attempts. Try again in 15 minutes." },
  }),
  route(async (req, res) => {
    const email = field(req.body, "email", true).toLowerCase();
    const {
      rows: [account],
    } = await pool.query(
      "SELECT id,name,email,role,password_hash,email_verified,is_active FROM users WHERE email=$1",
      [email],
    );
    if (
      !account?.is_active ||
      req.body.role !== account.role ||
      typeof req.body.password !== "string" ||
      !(await bcrypt.compare(req.body.password, account.password_hash))
    )
      fail(401, "Check your email, password and selected role");
    const { password_hash, ...user } = account;
    await logEvent(pool, user.id, "login");
    req.user = user;
    await audit(pool, req, "login", "user", user.id);
    await beginSession(res, user);
  }),
);
api.post(
  "/auth/forgot",
  route(async (req, res) => {
    const {
      rows: [user],
    } = await pool.query(
      "SELECT id,email FROM users WHERE email=$1 AND is_active",
      [field(req.body, "email").toLowerCase()],
    );
    if (user)
      void accountMail(user, "reset").catch(() =>
        console.warn("Reset delivery unavailable"),
      );
    res.json({
      message: "If an account exists, your request has been received.",
    });
  }),
);
api.post(
  "/auth/reset",
  route(async (req, res) => {
    const password = field(req.body, "password", true);
    if (password.length < 8 || Buffer.byteLength(password) > 72)
      fail(400, "Use 8 or more characters, up to 72 bytes");
    await transaction(async (db) => {
      const {
        rows: [u],
      } = await db.query(
        "SELECT user_id FROM account_tokens WHERE token_hash=$1 AND purpose='reset' AND expires_at>now() FOR UPDATE",
        [hashToken(field(req.body, "token", true))],
      );
      if (!u) fail(400, "Reset link is invalid or expired");
      await db.query("UPDATE users SET password_hash=$1 WHERE id=$2", [
        await bcrypt.hash(password, 12),
        u.user_id,
      ]);
      await db.query(
        "DELETE FROM account_tokens WHERE user_id=$1 AND purpose='reset'",
        [u.user_id],
      );
      await db.query(
        "UPDATE refresh_tokens SET revoked_at=now() WHERE user_id=$1",
        [u.user_id],
      );
    });
    res.sendStatus(204);
  }),
);
api.get(
  "/files/:key",
  auth(),
  route(async (req, res) => {
    if (!/^[0-9a-f-]{36}$/.test(req.params.key))
      fail(404, "Attachment missing");
    const {
      rows: [f],
    } = await pool.query(
      `SELECT file_type,file_name FROM (SELECT file_url,file_type,file_name,user_id FROM certificates WHERE deleted_at IS NULL UNION ALL SELECT thumbnail_url,thumbnail_type,thumbnail_name,user_id FROM certificates WHERE deleted_at IS NULL UNION ALL SELECT file_url,file_type,file_name,user_id FROM leave_requests UNION ALL SELECT file_url,file_type,file_name,user_id FROM claims UNION ALL SELECT f.file_url,f.file_type,f.file_name,c.user_id FROM claim_files f JOIN claims c ON c.id=f.claim_id) files WHERE file_url=$1 AND (user_id=$3 OR $2='admin' OR ($2='teacher' AND ${visible("files.user_id","$3")}))`,
      ["/files/" + req.params.key, req.user.role, req.user.id],
    );
    if (!f) fail(404, "Attachment missing");
    res
      .set("Cache-Control", "private, no-store")
      .type(f.file_type)
      .send(await readStored(req.params.key));
  }),
);
for (const role of roles) api.use("/" + role, auth(role));
const common = ["institute", "phone", "department"];
for (const [role, keys, table] of [
  [
    "student",
    [
      ...common,
      "roll_number",
      "degree",
      "branch",
      "college",
      "graduation_year",
      "cgpa",
      "linkedin",
      "github",
      "skills",
      "bio",
      "date_of_birth",
      "gender",
      "address",
      "city",
      "state",
    ],
    "student_profiles",
  ],
  [
    "teacher",
    [...common, "department", "designation", "employee_id"],
    "teacher_profiles",
  ],
]) {
  const path = "/" + role + "/profile";
  api.get(
    path,
    route(async (req, res) => {
      const {
        rows: [row],
      } = await pool.query(
        "SELECT u.name,p.department,p.details FROM users u JOIN " +
          table +
          " p ON p.user_id=u.id WHERE u.id=$1",
        [req.user.id],
      );
      if (!row) fail(404, "Profile missing");
      res.json({ ...row.details, department: row.department, name: row.name });
    }),
  );
  api.put(
    path,
    route(async (req, res) => {
      const name = field(req.body, "name", true),
        details = {};
      for (const key of keys)
        if (Object.hasOwn(req.body, key)) details[key] = field(req.body, key);
      await transaction(async (db) => {
        if (role === "teacher" && details.department !== undefined) {
          const {
            rows: [teacher],
          } = await db.query(
            "SELECT department,is_hod FROM teacher_profiles WHERE user_id=$1 FOR UPDATE",
            [req.user.id],
          );
          if (teacher.department.trim().toLowerCase() !== details.department.trim().toLowerCase())
            fail(403,"Ask an admin to assign your review department.");
        }
        await db.query("UPDATE users SET name=$1 WHERE id=$2", [
          name,
          req.user.id,
        ]);
        await db.query(
          "UPDATE " +
            table +
            " SET department=COALESCE($1::jsonb->>\'department\',department), details=details || $1::jsonb WHERE user_id=$2",
          [details, req.user.id],
        );
      });
      res.json({ name, ...details });
    }),
  );
}
api.get(
  "/student/certificates",
  route(async (req, res) =>
    res.json(
      (
        await pool.query(
          "SELECT * FROM certificates WHERE user_id=$1 AND deleted_at IS NULL AND (name ILIKE $2 OR organization ILIKE $2) AND ($3='' OR tags @> ARRAY[$3::text]) ORDER BY created_at DESC",
          [req.user.id, "%" + (req.query.q || "") + "%", req.query.tag || ""],
        )
      ).rows,
    ),
  ),
);
api.post(
  "/student/certificates",
  upload,
  route(async (req, res) => {
    const b = req.body,
      link = field(b, "link");
    if (link && !/^https?:\/\//i.test(link))
      fail(400, "Use an http or https certificate link");
    const values = [
      req.user.id,
      field(b, "name", true),
      field(b, "organization"),
      link,
      date(b, "issue_date"),
      date(b, "expiry_date"),
      field(b, "credential_id"),
    ];
    const row = await createRecord(
      req,
      "certificate",
      values,
      "INSERT INTO certificates(user_id,name,organization,link,issue_date,expiry_date,credential_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",
    );
    res.status(201).json(row);
  }),
);
api.delete(
  "/student/certificates/:id",
  route(async (req, res) => {
    const result = await pool.query(
      "UPDATE certificates SET deleted_at=now() WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL",
      [req.params.id, req.user.id],
    );
    if (!result.rowCount) fail(404, "Certificate missing");
    await audit(pool, req, "delete", "certificate", req.params.id);
    res.sendStatus(204);
  }),
);
export const requestsSQL =
  "SELECT r.*,u.name AS student,a.name AS approver,c.status activity_status,c.points_awarded activity_points FROM leave_requests r LEFT JOIN claims c ON c.leave_request_id=r.id JOIN users u ON u.id=r.user_id LEFT JOIN users a ON a.id=r.approved_by ";
const ordered = " ORDER BY r.created_at DESC,r.id";
api.get(
  "/student/requests",
  route(async (req, res) =>
    res.json(
      (
        await pool.query(requestsSQL + " WHERE r.user_id=$1" + ordered, [
          req.user.id,
        ])
      ).rows,
    ),
  ),
);
api.post(
  "/student/requests",
  upload,
  route(async (req, res) => {
    const b = req.body,
      start = date(b, "start_date", true),
      end = date(b, "end_date", true);
    if (!req.user.email_verified)
      fail(403, "Verify your email before submitting requests");
    if (end < start) fail(400, "End date must be on or after start date");
    const values = [
      req.user.id,
      field(b, "event_name", true),
      field(b, "type") || "Other",
      start,
      end,
      field(b, "proof"),
      field(b, "notes"),
    ];
    const row = await createRecord(
      req,
      "request",
      values,
      "INSERT INTO leave_requests(user_id,event_name,type,start_date,end_date,proof,notes) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",
    );
    res.status(201).json(row);
  }),
);
api.get(
  "/teacher/requests",
  route(async (req, res) => {
    const status = req.query.status || "pending";
    if (!["pending", "approved", "rejected"].includes(status))
      fail(400, "Invalid status");
    res.json(
      (
        await pool.query(
          requestsSQL.replace(
            "SELECT r.*",
            "SELECT EXISTS(SELECT 1 FROM teacher_profiles h JOIN student_profiles sp ON sp.user_id=r.user_id WHERE h.user_id=$2 AND h.is_hod AND h.department<>'' AND lower(h.department)=lower(sp.department) AND r.approved_by<>$2 AND r.overridden_at IS NULL AND r.status IN ('approved','rejected')) can_override,r.*",
          ) +
            " WHERE r.status=$1 AND " +
            visible("r.user_id", "$2") +
            " AND u.name ILIKE $3 AND ($4::date IS NULL OR r.end_date >= $4) AND ($5::date IS NULL OR r.start_date <= $5) AND ($6=\'\' OR r.type=$6)" +
            ordered,
          [
            status,
            req.user.id,
            "%" + (req.query.q || "") + "%",
            req.query.from || null,
            req.query.to || null,
            req.query.type || "",
          ],
        )
      ).rows,
    );
  }),
);
for (const [action, status] of [
  ["approve", "approved"],
  ["reject", "rejected"],
]) {
  api.post(
    "/teacher/requests/:id/" + action,
    route(async (req, res) => {
      const row = await transaction((db) =>
        decision(
          db,
          req,
          req.params.id,
          status,
          field(req.body, "remark"),
          req.body?.override === "true",
        ),
      );
      res.json(row);
    }),
  );
}
api.get(
  "/teacher/students",
  route(async (req, res) =>
    res.json(
      (
        await pool.query(
          `SELECT u.id,u.name,p.details->>'roll_number' AS roll_number,p.details->>'degree' AS degree,p.details->>'branch' AS branch,
 (SELECT count(*)::int FROM certificates WHERE user_id=u.id AND deleted_at IS NULL) AS certificates,
 (SELECT count(*)::int FROM leave_requests WHERE user_id=u.id) AS requests
 FROM users u JOIN student_profiles p ON p.user_id=u.id WHERE ${visible("u.id", "$1")} ORDER BY u.name`,
          [req.user.id],
        )
      ).rows,
    ),
  ),
);
api.post(
  "/student/requests/:id/withdraw",
  route(async (req, res) => {
    await transaction(async (db) => {
      const {
        rows: [r],
      } = await db.query(
        "UPDATE leave_requests SET status='withdrawn' WHERE id=$1 AND user_id=$2 AND status='pending' RETURNING *",
        [req.params.id, req.user.id],
      );
      if (!r) fail(404, "Pending request missing");
      await recordActivity(
        db,
        r,
        "withdrawn",
        "Request withdrawn",
        r.event_name,
      );
    });
    res.sendStatus(204);
  }),
);
installLanding(api,route);
installPassport(api, { route, fail, field });
installShowcase(api, { route, fail });
installSessions(api, { route, auth, fail });
installTools(api, { route, field, fail, requestsSQL });
installConvenience(api, { route, auth });
installAdmin(api, { route, fail, field, requestsSQL, ordered });
app.use((req, res) => res.status(404).json({ error: "Route missing" }));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (
    err.name === "ZodError" ||
    err.name === "MulterError" ||
    ["22007", "22008"].includes(err.code)
  )
    return res
      .status(err.code === "LIMIT_FILE_SIZE" ? 413 : 400)
      .json({ error: "Check the supplied fields, dates or file size" });
  if (process.env.SENTRY_DSN && !err.status) monitor.captureException(err);
  if (err.code === "23505")
    return res.status(409).json({ error: "This email or name already exists" });
  if (err.code === "22P02")
    return res.status(400).json({ error: "Invalid identifier" });
  const status = err.status || 500;
  res.status(status).json({
    error:
      status >= 500 && !err.status
        ? "Service unavailable. Please try again."
        : err.message,
  });
});
if (process.env.NODE_ENV !== "test") {
  cron.schedule(process.env.CRON_SCHEDULE || "0 8 * * *", () =>
    Promise.allSettled([expiryReminders(), importFeed()]).then((results) => {
      if (results.some((r) => r.status === "rejected"))
        console.warn("Daily job failed");
    }),
  );
  const timer = setInterval(
    () => flushMail().catch(() => console.warn("Mail queue unavailable")),
    10000,
  );
  timer.unref();
}
if (process.env.NODE_ENV !== "test")
  app.listen(process.env.PORT || 3001, process.env.HOST || "127.0.0.1", () =>
    console.log("CerTrack API listening on port", process.env.PORT || 3001),
  );
