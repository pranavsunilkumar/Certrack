import PDFDocument from "pdfkit";
import { fileURLToPath } from "node:url";
import { pool, transaction } from "./db.js";
import { page } from "./lists.js";
import { z } from "zod";

async function resumeCertificates(userId, fields) {
  // Older clients supply a free-text resume section.
  if (fields.certificate_ids === undefined) return fields.certificates || "";
  const chunks = Object.keys(fields).filter(k => /^certificate_ids(?:_\d+)?$/.test(k))
    .sort((a,b) => Number(a.split("_")[2] || 0) - Number(b.split("_")[2] || 0));
  const ids = [...new Set(chunks.flatMap(key => fields[key] ? fields[key].split(",") : []))];
  z.array(z.uuid()).parse(ids);
  const {rows} = await pool.query(
    `SELECT name,organization,trust_level,revoked_at FROM certificates
     WHERE user_id=$1 AND id=ANY($2::uuid[]) AND deleted_at IS NULL
     ORDER BY array_position($2::uuid[],id)`, [userId,ids],
  );
  return rows.map(c => [c.name,c.organization,
    "[" + (c.revoked_at ? "Verification revoked" : c.trust_level || "Self-declared") + "]",
  ].filter(Boolean).join(" · ")).join("\n");
}
export function installConvenience(api, { route, auth }) {
  api.get(
    "/notifications",
    auth(),
    route(async (req, res) => {
      const data = await page(
        req,
        "SELECT * FROM notifications WHERE user_id=$1",
        [req.user.id],
        ["title", "body"],
        "created_at DESC,id",
      );
      const {
        rows: [{ unread }],
      } = await pool.query(
        "SELECT count(*)::int unread FROM notifications WHERE user_id=$1 AND read_at IS NULL",
        [req.user.id],
      );
      res.json({ ...data, unread });
    }),
  );
  api.post(
    "/notifications/read",
    auth(),
    route(async (req, res) => {
      await pool.query(
        "UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL",
        [req.user.id],
      );
      res.sendStatus(204);
    }),
  );
  api.get(
    "/student/balance",
    route(async (req, res) => {
      const {
        rows: [r],
      } = await pool.query(
        "SELECT b.*,coalesce(i.event_types,ARRAY['Hackathon','Competition','Workshop','Leave','Other']) event_types FROM student_profiles s CROSS JOIN leave_balance($1,extract(year FROM current_date)::int)b LEFT JOIN institutes i ON i.name=s.details->>'institute' AND i.deleted_at IS NULL WHERE s.user_id=$1",
        [req.user.id],
      );
      res.json(r);
    }),
  );
  api.post(
    "/student/resume.pdf",
    route(async (req, res) => {
      const sections = {...req.body, certificates:await resumeCertificates(req.user.id,req.body)};
      const doc = new PDFDocument({ margin: 54, size: "A4" });
      res.type("application/pdf");
      doc.pipe(res);
      doc
        .font(
          fileURLToPath(
            new URL("../assets/InstrumentSerif-Regular.ttf", import.meta.url),
          ),
        )
        .fontSize(29)
        .text(req.body.name || req.user.name);
      doc
        .font(
          fileURLToPath(
            new URL("../assets/Inter-Regular.ttf", import.meta.url),
          ),
        )
        .fontSize(12)
        .text(req.body.role || "");
      for (const k of [
        "education",
        "summary",
        "skills",
        "experience",
        "certificates",
      ])
        if (sections[k]) {
          doc
            .moveDown()
            .fontSize(13)
            .text(k.toUpperCase())
            .moveDown(0.3)
            .fontSize(10)
            .text(sections[k]);
        }
      doc.end();
    }),
  );
}
export async function expiryReminders() {
  await transaction(async (db) => {
    const { rows } = await db.query(
      `INSERT INTO reminders_sent SELECT id,expiry_date,expiry_date-current_date FROM certificates WHERE deleted_at IS NULL AND expiry_date-current_date IN (0,7,30) ON CONFLICT DO NOTHING RETURNING *`,
    );
    for (const r of rows) {
      const {
        rows: [c],
      } = await db.query(
        "SELECT c.name,u.id,u.email FROM certificates c JOIN users u ON u.id=c.user_id WHERE c.id=$1",
        [r.certificate_id],
      );
      const body =
        c.name +
        " expires " +
        (r.threshold ? "in " + r.threshold + " days" : "today");
      await db.query(
        "INSERT INTO notifications(user_id,type,title,body,link) VALUES($1,'certificate_expiry','Certificate reminder',$2,'/student?tab=Certificates')",
        [c.id, body],
      );
      await db.query(
        "INSERT INTO mail_queue(recipient,title,body) VALUES($1,'Certificate reminder',$2)",
        [c.email, body],
      );
    }
  });
}
