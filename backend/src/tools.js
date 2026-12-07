import { pool, transaction, logEvent } from "./db.js";
import { page, pageQuery } from "./lists.js";
import { decision, audit, visible } from "./workflow.js";
import { accountMail, newToken } from "./mailer.js";
import bcrypt from "bcryptjs";
import { parse } from "csv-parse/sync";
import multer from "multer";
import PDFDocument from "pdfkit";
import QueryStream from "pg-query-stream";
import { once } from "node:events";
import { z } from "zod";
const uuid = z.string().uuid();
const csvUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 1024 * 1024, files: 1, fields: 0 },
}).single("file");
export function installTools(api, { route, fail, field, requestsSQL }) {
  api.post(
    "/teacher/bulk/:action",
    route(async (req, res) => {
      const ids = z
        .array(uuid)
        .min(1)
        .max(100)
        .parse((req.body.ids || "").split(","))
        .sort();
      if (!["approve", "reject"].includes(req.params.action))
        fail(400, "Unknown decision");
      await transaction(async (db) => {
        for (const id of new Set(ids))
          await decision(
            db,
            req,
            id,
            req.params.action === "approve" ? "approved" : "rejected",
            field(req.body, "remark"),
          );
      });
      res.sendStatus(204);
    }),
  );
  api.get(
    "/teacher/calendar",
    route(async (req, res) => {
      const month = z
        .string()
        .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
        .parse(req.query.month);
      res.json(
        await page(
          req,
          `SELECT d::date AS "day",string_agg(u.name,', ' ORDER BY u.name) names,count(*)::int count FROM leave_requests r JOIN users u ON u.id=r.user_id CROSS JOIN generate_series(greatest(r.start_date,$1::date),least(r.end_date,($1::date+interval '1 month - 1 day')::date),'1 day') d WHERE r.status='approved' AND ` +
            visible("r.user_id", "$2") +
            " GROUP BY d",
          [month + "-01", req.user.id],
          ["names"],
          '"day"',
        ),
      );
    }),
  );
  api.get(
    "/teacher/students/:id",
    route(async (req, res) => {
      const {
        rows: [profile],
      } = await pool.query(
        "SELECT p.details,p.department,u.name FROM student_profiles p JOIN users u ON u.id=p.user_id WHERE p.user_id=$1 AND " +
          visible("p.user_id", "$2"),
        [req.params.id, req.user.id],
      );
      if (!profile) fail(404, "Student missing");
      const certificates = await page(
        req,
        "SELECT * FROM certificates WHERE user_id=$1 AND deleted_at IS NULL",
        [req.params.id],
        ["name", "organization"],
        "created_at DESC",
      );
      const requests = await page(
        req,
        requestsSQL + " WHERE r.user_id=$1",
        [req.params.id],
        ["event_name"],
        "created_at DESC",
      );
      res.json({
        profile: {
          ...profile.details,
          name: profile.name,
          department: profile.department,
        },
        certificates,
        requests,
      });
    }),
  );
  api.get(
    "/admin/audit",
    route(async (req, res) =>
      res.json(
        await page(
          req,
          `SELECT a.*,u.name actor FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id WHERE coalesce(u.name,'') ILIKE $1 AND a.action ILIKE $2 AND ($3::date IS NULL OR a.created_at::date=$3)`,
          [
            "%" + (req.query.actor || "") + "%",
            "%" + (req.query.action || "") + "%",
            req.query.date || null,
          ],
          ["action", "entity", "actor"],
          "created_at DESC,id",
        ),
      ),
    ),
  );
  api.put(
    "/admin/users/:id",
    route(async (req, res) => {
      const action = z
        .enum(["deactivate", "reactivate", "hod", "institute", "department", "cohort", "reset"])
        .parse(req.body.action);
      await transaction(async (db) => {
        const {
          rows: [u],
        } = await db.query(
          "SELECT id,role,email FROM users WHERE id=$1 FOR UPDATE",
          [req.params.id],
        );
        if (!u) fail(404, "User missing");
        const table =
          u.role === "teacher" ? "teacher_profiles" : "student_profiles";
        if (action === "reset") {
          if (!(await accountMail(u, "reset")))
            fail(503, "Reset email could not be delivered");
        }
        if (action === "deactivate" || action === "reactivate") {
          if (u.id === req.user.id && action === "deactivate")
            fail(400, "Your current account must stay active");
          await db.query("UPDATE users SET is_active=$1 WHERE id=$2", [
            action === "reactivate",
            u.id,
          ]);
          if (action === "deactivate")
            await db.query(
              "UPDATE refresh_tokens SET revoked_at=now() WHERE user_id=$1",
              [u.id],
            );
        }
        if (action === "hod") {
          if (u.role !== "teacher") fail(400, "Choose a teacher");
          await db.query(
            "UPDATE teacher_profiles SET is_hod=$1 WHERE user_id=$2",
            [z.enum(["true", "false"]).parse(req.body.value) === "true", u.id],
          );
        }
        if(action==="department"){
          if(u.role==="admin")fail(400,"Choose a student or teacher.");
          const department=z.string().trim().min(1).max(200).parse(req.body.value);
          if(u.role==="teacher" && (await db.query("SELECT 1 FROM teacher_profiles WHERE user_id=$1 AND is_hod AND lower(department)<>lower($2)",[u.id,department])).rowCount)fail(409,"Remove the HOD assignment before changing departments.");
          await db.query("UPDATE "+table+" SET department=$1 WHERE user_id=$2",[department,u.id]);
        }
        if (action === "cohort") {
          if(u.role!=="student")fail(400,"Choose a student.");
          const batch=z.string().trim().min(1).max(80).parse(req.body.admission_batch);
          const type=z.enum(["Regular","Lateral Entry"]).parse(req.body.student_type);
          await db.query("UPDATE student_profiles SET admission_batch=$1,student_type=$2 WHERE user_id=$3",[batch,type,u.id]);
        }
        if (action === "institute") {
          if (u.role === "admin") fail(400, "Select a student or teacher");
          const name = field(req.body, "value", true);
          if (
            !(
              await db.query(
                "SELECT 1 FROM institutes WHERE name=$1 AND deleted_at IS NULL",
                [name],
              )
            ).rowCount
          )
            fail(400, "Choose an active institute");
          await db.query(
            "UPDATE " +
              table +
              " SET details=jsonb_set(details,'{institute}',to_jsonb($1::text)) WHERE user_id=$2",
            [name, u.id],
          );
        }
        await audit(db, req, action, "user", u.id);
      });
      res.sendStatus(204);
    }),
  );
  api.put(
    "/admin/institutes/:id",
    route(async (req, res) => {
      const limit = z.coerce
          .number()
          .int()
          .min(0)
          .max(366)
          .parse(req.body.day_limit),
        types = z
          .array(z.string().trim().min(1).max(80))
          .min(1)
          .max(40)
          .parse((req.body.event_types || "").split(","));
      const { rowCount } = await pool.query(
        "UPDATE institutes SET day_limit=$1,event_types=$2 WHERE id=$3 AND deleted_at IS NULL",
        [limit, [...new Set(types)], req.params.id],
      );
      if (!rowCount) fail(404, "Institute missing");
      res.sendStatus(204);
    }),
  );
  api.get(
    "/admin/deleted",
    route(async (req, res) =>
      res.json(
        await page(
          req,
          "SELECT id,name,deleted_at,'certificate' kind FROM certificates WHERE deleted_at IS NOT NULL UNION ALL SELECT id,name,deleted_at,'institute' kind FROM institutes WHERE deleted_at IS NOT NULL",
          [],
          ["name", "kind"],
          "deleted_at DESC,id",
        ),
      ),
    ),
  );
  for (const [path, table, owner] of [
    ["/student/certificates", "certificates", true],
    ["/admin/certificates", "certificates", false],
    ["/admin/institutes", "institutes", false],
  ]) {
    api.post(
      path + "/:id/restore",
      route(async (req, res) => {
        const args = [req.params.id];
        if (owner) args.push(req.user.id);
        const { rowCount } = await pool.query(
          "UPDATE " +
            table +
            " SET deleted_at=NULL WHERE id=$1 AND deleted_at IS NOT NULL" +
            (owner ? " AND user_id=$2" : ""),
          args,
        );
        if (!rowCount) fail(404, "Deleted record missing");
        res.sendStatus(204);
      }),
    );
  }
  api.post(
    "/admin/import/:mode",
    csvUpload,
    route(async (req, res) => {
      if (!req.file) fail(400, "Choose a CSV file");
      let rows;
      try {
        rows = parse(req.file.buffer, {
          columns: true,
          bom: true,
          trim: true,
          skip_empty_lines: true,
        });
      } catch {
        fail(400, "Unable to read CSV");
      }
      if (!rows.length || rows.length > 500)
        fail(400, "Use a CSV with 1 to 500 students");
      const seen = new Set(),
        existing = new Set(
          (
            await pool.query(
              "SELECT email FROM users WHERE email=ANY($1::text[])",
              [rows.map((r) => (r.email || "").toLowerCase())],
            )
          ).rows.map((r) => r.email),
        );
      const preview = rows.map((r) => {
        const email = (r.email || "").toLowerCase();
        const error = !r.name?.trim()
          ? "Name required"
          : !z.email().safeParse(email).success
            ? "Invalid email"
            : seen.has(email) || existing.has(email)
              ? "Duplicate email"
              : "";
        seen.add(email);
        return {
          name: r.name,
          email,
          institute: r.institute || "",
          department: r.department || "",
          error,
        };
      });
      if (req.params.mode === "preview") {
        const { page, limit, q } = pageQuery.parse(req.query);
        const matches = preview.filter((row) =>
          Object.values(row).some((v) =>
            String(v).toLowerCase().includes(q.toLowerCase()),
          ),
        );
        return res.json({
          rows: matches.slice((page - 1) * limit, page * limit),
          total: matches.length,
          page,
          limit,
          invalid: preview.filter((r) => r.error).length,
        });
      }
      if (req.params.mode !== "confirm" || preview.some((r) => r.error))
        fail(400, "Resolve all row errors before importing");
      const created = await transaction(async (db) => {
        const users = [];
        for (const r of preview) {
          const {
            rows: [u],
          } = await db.query(
            "INSERT INTO users(name,email,role,password_hash) VALUES($1,$2,'student',$3) RETURNING id,email",
            [r.name, r.email, await bcrypt.hash(newToken(), 12)],
          );
          await db.query(
            "INSERT INTO student_profiles(user_id,department,details) VALUES($1,$2,$3)",
            [u.id, r.department, { institute: r.institute }],
          );
          await logEvent(db, u.id, "signup");
          users.push(u);
        }
        await audit(db, req, "import", "students", null, {
          count: users.length,
        });
        return users;
      });
      for (const u of created)
        void accountMail(u, "reset").catch(() =>
          console.warn("Import reset unavailable"),
        );
      res.json({ count: created.length });
    }),
  );
  api.get(
    "/admin/export/:kind/:format",
    route(async (req, res) => {
      const kind = z
          .enum(["users", "requests", "analytics"])
          .parse(req.params.kind),
        format = z.enum(["csv", "pdf"]).parse(req.params.format);
      const queries = {
        users: [
          "SELECT name,email,role,is_active,created_at FROM users WHERE ($1='' OR role=$1) AND (name ILIKE $2 OR email ILIKE $2) ORDER BY name",
          [req.query.role || "", "%" + (req.query.q || "") + "%"],
        ],
        requests: [
          `SELECT u.name student,r.event_name,r.type,r.start_date,r.end_date,r.status,r.remark FROM leave_requests r JOIN users u ON u.id=r.user_id WHERE ($1='' OR r.status=$1) AND (u.name ILIKE $2 OR r.event_name ILIKE $2) ORDER BY r.created_at DESC`,
          [req.query.status || "", "%" + (req.query.q || "") + "%"],
        ],
        analytics: [
          `SELECT * FROM (
 SELECT 'daily '||kind metric,created_at::date::text label,count(*)::numeric value FROM analytics_events GROUP BY kind,created_at::date
 UNION ALL SELECT 'monthly growth',to_char(created_at,'YYYY-MM'),count(*) FROM analytics_events WHERE kind='signup' GROUP BY 2
 UNION ALL SELECT 'approval breakdown',status,count(*) FROM leave_requests GROUP BY status
 UNION ALL SELECT 'students per institute',details->>'institute',count(*) FROM student_profiles WHERE coalesce(details->>'institute','')<>'' GROUP BY 2
 UNION ALL SELECT 'active users','last seven days',count(DISTINCT user_id) FROM analytics_events WHERE created_at>=now()-interval '7 days'
 UNION ALL SELECT 'approval rate','percent',round(100.0*count(*) FILTER(WHERE status='approved')/nullif(count(*) FILTER(WHERE status IN ('approved','rejected')),0),1) FROM leave_requests) report
 WHERE metric ILIKE $1 OR label ILIKE $1 ORDER BY metric,label`,
          ["%" + (req.query.q || "") + "%"],
        ],
      };
      await audit(pool, req, "export", kind, null, { format });
      const db = await pool.connect();
      try {
        const stream = db.query(new QueryStream(...queries[kind]));
        res.attachment("certrack-" + kind + "." + format);
        res.on("close", () => stream.destroy());
        const doc = format === "pdf" ? new PDFDocument({ margin: 44 }) : null;
        if (doc) {
          doc.pipe(res);
          doc
            .fontSize(22)
            .text("CerTrack · " + kind)
            .moveDown()
            .fontSize(10);
        }
        let first = true;
        const csv = (v) => {
          const s = String(v ?? "");
          return (
            '"' +
            (/^[=+\-@\t\r]/.test(s) ? "'" : "") +
            s.replaceAll('"', '""') +
            '"'
          );
        };
        for await (const row of stream) {
          if (doc)
            doc
              .text(
                Object.entries(row)
                  .map(([k, v]) => k + ": " + (v ?? "—"))
                  .join("   "),
              )
              .moveDown();
          else {
            const line =
              (first ? Object.keys(row).join(",") + "\r\n" : "") +
              Object.values(row).map(csv).join(",") +
              "\r\n";
            if (!res.write(line)) await once(res, "drain");
          }
          first = false;
        }
        if (doc) doc.end();
        else res.end();
      } finally {
        db.release();
      }
    }),
  );
}
