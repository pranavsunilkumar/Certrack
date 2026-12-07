import { transaction, logEvent } from "./db.js";
import { sendMail } from "./mailer.js";
import { storeFile, removeFile } from "./storage.js";
export const departmentSQL = `SELECT t.user_id,t.is_hod,t.department FROM teacher_profiles t JOIN users tu ON tu.id=t.user_id AND tu.is_active
 JOIN student_profiles s ON s.user_id=$1 WHERE s.department<>'' AND lower(t.department)=lower(s.department)`;
export const visible = (student, teacher) =>
  "EXISTS(SELECT 1 FROM (" +
  departmentSQL.replace("$1", student) +
  ") eligible WHERE eligible.user_id=" +
  teacher +
  ")";
export async function createRecord(req, kind, values, sql) {
  const file = await storeFile(req.file);
  let thumbnail;
  try {
    thumbnail = await storeFile(req.thumbnail);
    return await transaction(async (db) => {
      await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [
        req.user.id,
      ]);
      if (kind === "request") {
        const {
          rows: [student],
        } = await db.query(
          "SELECT i.event_types FROM student_profiles p LEFT JOIN institutes i ON i.name=p.details->>'institute' AND i.deleted_at IS NULL WHERE p.user_id=$1",
          [req.user.id],
        );
        if (student?.event_types && !student.event_types.includes(values[2]))
          throw Object.assign(
            new Error("Choose an event type configured by your institute"),
            { status: 400 },
          );
      }
      const {
        rows: [r],
      } = await db.query(sql, values);
      const table = kind === "request" ? "leave_requests" : "certificates";
      if (file) {
        await db.query(
          "UPDATE " +
            table +
            " SET file_url=$1,file_name=$2,file_size=$3,file_type=$4" +
            (kind === "certificate" ? ",file_hash=$6" : "") +
            " WHERE id=$5",
          kind === "certificate"
            ? [file.url, file.name, file.size, file.type, r.id, file.hash]
            : [file.url, file.name, file.size, file.type, r.id],
        );
        Object.assign(r, {
          file_url: file.url,
          file_name: file.name,
          file_type: file.type,
          file_size: file.size,
          ...(kind === "certificate" ? { file_hash: file.hash } : {}),
        });
      }
      await logEvent(
        db,
        req.user.id,
        kind === "request" ? "request_created" : "certificate_added",
      );
      if (thumbnail) {
        await db.query(
          "UPDATE certificates SET thumbnail_url=$1,thumbnail_name=$2,thumbnail_type=$3 WHERE id=$4",
          [thumbnail.url, thumbnail.name, thumbnail.type, r.id],
        );
        r.thumbnail_url = thumbnail.url;
      }
      if (kind === "certificate") {
        const tags = [
          ...new Set(
            (req.body.tags || "")
              .split(",")
              .map((t) => t.trim().toLowerCase())
              .filter(Boolean),
          ),
        ];
        await db.query("UPDATE certificates SET tags=$1 WHERE id=$2", [
          tags,
          r.id,
        ]);
        r.tags = tags;
      }
      if (kind === "request") {
        await applyLeaveChecks(db,r);
      }
      if (kind === "request")
        await recordActivity(db, r, "new_request", "New request", r.event_name);
      return r;
    });
  } catch (e) {
    await Promise.all([removeFile(file), removeFile(thumbnail)]);
    throw e;
  }
}
export async function applyLeaveChecks(db,r) {
const {
          rows: [info],
        } = await db.query(
          `SELECT EXISTS(SELECT 1 FROM leave_requests WHERE user_id=$1 AND id<>$2 AND status<>'rejected' AND start_date<=$4::date AND end_date>=$3::date) overlap,
   ($4::date-$3::date+1)>7 long,EXISTS(SELECT 1 FROM generate_series(extract(year FROM $3::date)::int,extract(year FROM $4::date)::int) y CROSS JOIN LATERAL leave_balance($1,y)b WHERE used+least($4::date,make_date(y,12,31))-greatest($3::date,make_date(y,1,1))+1>day_limit) exceeds`,
          [r.user_id, r.id, r.start_date, r.end_date],
        );
        r.flags = [
          ...(info.overlap ? ["Overlaps another request"] : []),
          ...(info.long ? ["Longer than seven days"] : []),
        ];
        r.balance_warning = info.exceeds;
        await db.query(
          "UPDATE leave_requests SET flags=$1,balance_warning=$2 WHERE id=$3",
          [r.flags, r.balance_warning, r.id],
        );
}
export async function recordActivity(db, r, type, title, body) {
  const teacherSide = ["new_request", "withdrawn"].includes(type);
  const recipients = teacherSide
    ? (
        await db.query(
          "SELECT u.id,u.email FROM (" +
            departmentSQL +
            ") t JOIN users u ON u.id=t.user_id",
          [r.user_id],
        )
      ).rows
    : (await db.query("SELECT id,email FROM users WHERE id=$1", [r.user_id]))
        .rows;
  for (const u of recipients) {
    await db.query(
      "INSERT INTO notifications(user_id,type,title,body,link) VALUES($1,$2,$3,$4,$5)",
      [
        u.id,
        type,
        title,
        body,
        teacherSide
          ? "/teacher"
          : "/student?tab=Leave%20%2F%20event%20requests",
      ],
    );
    await db.query(
      "INSERT INTO mail_queue(recipient,title,body) VALUES($1,$2,$3)",
      [u.email, title, body],
    );
  }
}
export async function flushMail() {
  await transaction(async (db) => {
    const { rows } = await db.query(
      "SELECT * FROM mail_queue WHERE attempted_at IS NULL ORDER BY id LIMIT 20 FOR UPDATE SKIP LOCKED",
    );
    for (const row of rows) {
      const sent = await sendMail(row.recipient, row.title, row.body);
      await db.query(
        "UPDATE mail_queue SET attempted_at=now(),sent=$1 WHERE id=$2",
        [sent, row.id],
      );
    }
  });
}
export async function decision(db, req, id, status, remark, override = false) {
  const {
    rows: [r],
  } = await db.query(
    "SELECT r.*,t.is_hod,t.department teacher_department,s.department student_department FROM leave_requests r JOIN student_profiles s ON s.user_id=r.user_id JOIN teacher_profiles t ON t.user_id=$2 WHERE r.id=$1 AND " +
      visible("r.user_id", "$2") +
      " FOR UPDATE OF r",
    [id, req.user.id],
  );
  if (
    !r ||
    (!override && r.status !== "pending") ||
    (override &&
      (!r.is_hod ||
        !r.student_department ||
        r.teacher_department.toLowerCase() !==
          r.student_department.toLowerCase() ||
        !["approved", "rejected"].includes(r.status) ||
        r.overridden_at ||
        r.approved_by === req.user.id ||
        r.status === status))
  )
    throw Object.assign(new Error("Request is unavailable for this decision"), {
      status: 404,
    });
  if (status === "rejected" && !remark)
    throw Object.assign(new Error("A rejection reason is required"), {
      status: 400,
    });
  const {
    rows: [updated],
  } = await db.query(
    "UPDATE leave_requests SET status=$1,remark=$2,approved_by=$3,decided_at=now(),mail_sent=false,mail_sent_at=NULL" +
      (override ? ",overridden_by=$3,overridden_at=now()" : "") +
      " WHERE id=$4 RETURNING *",
    [status, remark, req.user.id, id],
  );
  await logEvent(db, req.user.id, "request_" + status);
  await recordActivity(
    db,
    r,
    override ? "override" : status,
    (override ? "Decision updated · " : "Request ") + status,
    [r.event_name, remark].filter(Boolean).join(" — "),
  );
  await audit(db, req, override ? "override" : status, "request", id, {
    previous: r.status,
    previous_approver: r.approved_by,
    previous_remark: r.remark,
  });
  return updated;
}
export function audit(db, req, action, entity, id = null, meta = {}) {
  return db.query(
    "INSERT INTO audit_logs(actor_id,action,entity,entity_id,meta,ip) VALUES($1,$2,$3,$4,$5,$6)",
    [req.user?.id || null, action, entity, id, meta, req.ip],
  );
}
