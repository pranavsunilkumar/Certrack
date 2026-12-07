import { checkStatement } from "./passport-rules.js";
import { z } from "zod";
import RSSParser from "rss-parser";
import { pool } from "./db.js";
import { page } from "./lists.js";
const url = z.url({ protocol: /^https?$/ });
const item = z.object({
  title: z.string().trim().min(1).max(220),
  type: z.enum(["Course", "Contest"]),
  topic: z.string().max(100).default(""),
  link: url,
  deadline: z.union([z.iso.date(), z.literal("")]).optional(),
  source: z.string().max(220).default(""),
});
async function saveItem(raw) {
  const v = item.parse(raw);
  return (
    await pool.query(
      `INSERT INTO courses_contests(title,type,topic,link,deadline,source) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(link) DO UPDATE SET title=excluded.title,type=excluded.type,topic=excluded.topic,deadline=excluded.deadline,source=excluded.source RETURNING *`,
      [v.title, v.type, v.topic, v.link, v.deadline || null, v.source],
    )
  ).rows[0];
}
export async function importFeed() {
  const source = process.env.COURSES_FEED_URL;
  if (!source) return 0;
  const res = await fetch(url.parse(source), {
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw Error("Feed unavailable");
  let size = 0;
  const chunks = [];
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > 2 * 1024 * 1024) throw Error("Feed exceeds 2 MB");
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString();
  let entries;
  if (/^\s*[[{]/.test(text)) {
    const value = JSON.parse(text);
    entries = Array.isArray(value) ? value : value.items;
  } else {
    const feed = await new RSSParser().parseString(text);
    entries = feed.items.map((x) => ({
      title: x.title,
      type: "Course",
      link: x.link,
      topic: x.categories?.[0] || "",
      source: feed.title || "",
    }));
  }
  let count = 0;
  for (const raw of z.array(z.unknown()).max(500).parse(entries)) {
    if (item.safeParse(raw).success) {
      await saveItem(raw);
      count++;
    }
  }
  return count;
}
export function installShowcase(api, { route, fail }) {
  api.get(
    "/public/verify/:code",
    route(async (req, res) => {
      const {
        rows: [c],
      } = await pool.query(
        `SELECT c.name,c.organization,c.issue_date,c.trust_level,c.verified_at,c.revoked_at,
                u.name holder,v.name verifier
         FROM certificates c
         JOIN users u ON u.id=c.user_id AND u.is_active
         LEFT JOIN users v ON v.id=c.verified_by
         WHERE verify_code=$1 AND is_public AND deleted_at IS NULL`,
        [req.params.code],
      );
      if (c) return res.json({ kind: "certificate", ...c });

      const {
        rows: [cl],
      } = await pool.query(
        `SELECT c.title name,c.organization,c.end_date issue_date,c.trust_level,c.verified_at,c.revoked_at,
                c.points_awarded,c.level,rc.name category_name,u.name holder,v.name verifier
         FROM claims c
         JOIN users u ON u.id=c.user_id AND u.is_active
         JOIN rule_categories rc ON rc.id=c.category_id
         LEFT JOIN users v ON v.id=c.verified_by
         WHERE c.verify_code=$1 AND EXISTS(SELECT 1 FROM certificates cert WHERE cert.id=c.certificate_id AND cert.is_public AND cert.deleted_at IS NULL)`,
        [req.params.code],
      );
      if (cl) return res.json({ kind: "claim", ...cl });

      const statement=await checkStatement(req.params.code);
      if(statement) return res.json(statement);
      if((await pool.query("SELECT 1 FROM student_profiles WHERE statement_code=$1",[req.params.code])).rowCount)
        return res.json({kind:"statement",current:false,legacy:true});
      fail(404, "This certificate or statement is private or unavailable");
    }),
  );
  api.get(
    "/public/portfolio/:username",
    route(async (req, res) => {
      const {
        rows: [p],
      } = await pool.query(
        "SELECT s.user_id,u.name,s.details->>'bio' bio,s.details->>'skills' skills,s.details->>'linkedin' linkedin,s.details->>'github' github,s.details->>'institute' institute,s.details->>'roll_number' usn,(SELECT ps.code FROM passport_statements ps WHERE ps.user_id=s.user_id ORDER BY issued_at DESC LIMIT 1) statement_code FROM student_profiles s JOIN users u ON u.id=s.user_id AND u.is_active WHERE lower(username)=lower($1) AND portfolio_public",
        [req.params.username],
      );
      if (!p) fail(404, "Portfolio unavailable");
      const { user_id, ...profile } = p;
      const {
        rows: [pts],
      } = await pool.query(
        "SELECT coalesce(sum(points_awarded),0)::int verified_total,count(*)::int verified_count FROM claims WHERE user_id=$1 AND status='approved'",
        [user_id],
      );
      res.json({
        profile: { ...profile, ...pts },
        certificates: await page(
          req,
          "SELECT c.name,c.verify_code,c.organization,c.issue_date,c.trust_level,c.revoked_at,CASE WHEN c.revoked_at IS NULL AND c.trust_level='Faculty-verified' THEN v.name END verifier FROM certificates c LEFT JOIN users v ON v.id=c.verified_by WHERE c.user_id=$1 AND c.is_public AND c.deleted_at IS NULL",
          [user_id],
          ["name", "organization"],
          "name,verify_code",
        ),
      });
    }),
  );
  api.put(
    "/student/certificates/:id/visibility",
    route(async (req, res) => {
      const { rowCount } = await pool.query(
        "UPDATE certificates SET is_public=$1 WHERE id=$2 AND user_id=$3 AND deleted_at IS NULL",
        [
          z.enum(["true", "false"]).parse(req.body.value) === "true",
          req.params.id,
          req.user.id,
        ],
      );
      if (!rowCount) fail(404, "Certificate missing");
      res.sendStatus(204);
    }),
  );
  api.get(
    "/student/portfolio",
    route(async (req, res) =>
      res.json(
        (
          await pool.query(
            "SELECT username,portfolio_public FROM student_profiles WHERE user_id=$1",
            [req.user.id],
          )
        ).rows[0],
      ),
    ),
  );
  api.put(
    "/student/portfolio",
    route(async (req, res) => {
      const enabled =
          z.enum(["true", "false"]).parse(req.body.visible) === "true",
        username = (req.body.username || "").trim().toLowerCase();
      if (enabled || username)
        z.string()
          .regex(/^[a-z0-9_-]{3,32}$/)
          .parse(username);
      await pool.query(
        "UPDATE student_profiles SET username=$1,portfolio_public=$2 WHERE user_id=$3",
        [username || null, enabled, req.user.id],
      );
      res.sendStatus(204);
    }),
  );
  api.get(
    "/student/roles",
    route(async (req, res) =>
      res.json(
        await page(req, "SELECT * FROM job_roles", [], ["name"], "name"),
      ),
    ),
  );
  for (const role of ["student", "admin"])
    api.get(
      "/" + role + "/feed/topics",
      route(async (req, res) =>
        res.json(
          await page(
            req,
            "SELECT DISTINCT topic FROM courses_contests WHERE coalesce(topic,'')<>''" +
              (role === "student"
                ? " AND (type<>'Contest' OR deadline IS NULL OR deadline>=current_date)"
                : ""),
            [],
            ["topic"],
            "topic",
          ),
        ),
      ),
    );
  for (const role of ["student", "admin"])
    api.get(
      "/" + role + "/feed",
      route(async (req, res) => {
        const sql =
          "SELECT c.*,EXISTS(SELECT 1 FROM bookmarks b WHERE user_id=$1 AND item_id=c.id) bookmarked FROM courses_contests c WHERE ($2='' OR type=$2) AND ($3='' OR topic=$3)" +
          (role === "student"
            ? " AND (type<>'Contest' OR deadline IS NULL OR deadline>=current_date)"
            : "");
        res.json(
          await page(
            req,
            sql,
            [req.user.id, req.query.type || "", req.query.topic || ""],
            ["title", "topic", "source"],
            "title,id",
          ),
        );
      }),
    );
  api.post(
    "/student/feed/:id/bookmark",
    route(async (req, res) => {
      if (req.body.value === "true")
        await pool.query(
          "INSERT INTO bookmarks(user_id,item_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
          [req.user.id, req.params.id],
        );
      else
        await pool.query(
          "DELETE FROM bookmarks WHERE user_id=$1 AND item_id=$2",
          [req.user.id, req.params.id],
        );
      res.sendStatus(204);
    }),
  );
  api.post(
    "/admin/feed",
    route(async (req, res) => res.status(201).json(await saveItem(req.body))),
  );
  api.put(
    "/admin/feed/:id",
    route(async (req, res) => {
      const v = item.parse(req.body);
      const { rowCount } = await pool.query(
        "UPDATE courses_contests SET title=$1,type=$2,topic=$3,link=$4,deadline=$5,source=$6 WHERE id=$7",
        [
          v.title,
          v.type,
          v.topic,
          v.link,
          v.deadline || null,
          v.source,
          req.params.id,
        ],
      );
      if (!rowCount) fail(404, "Item missing");
      res.sendStatus(204);
    }),
  );
  api.delete(
    "/admin/feed/:id",
    route(async (req, res) => {
      const { rowCount } = await pool.query(
        "DELETE FROM courses_contests WHERE id=$1",
        [req.params.id],
      );
      if (!rowCount) fail(404, "Item missing");
      res.sendStatus(204);
    }),
  );
}
