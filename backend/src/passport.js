import { publishRules, resolveRuleSet, statementData, matchingRule } from "./passport-rules.js";
import PDFDocument from "pdfkit";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { pool, transaction, logEvent } from "./db.js";
import { upload, storeFile, removeFile } from "./storage.js";
import { audit, visible, recordActivity, applyLeaveChecks, departmentSQL } from "./workflow.js";

const uuid = z.string().uuid();

export function computePassport(ruleSet, categories, claims) {
  const catMap = new Map();
  for (const c of categories) {
    catMap.set(c.id, {
      ...c,
      verified_points: 0,
      raw_verified_points: 0,
      pending_points: 0,
      claim_count: 0,
    });
  }
  for (const cl of claims) {
    const cat = catMap.get(cl.category_id);
    if (!cat) continue;
    cat.claim_count++;
    if (cl.status === "approved") {
      cat.raw_verified_points += Number(cl.points_awarded || 0);
      cat.verified_points = cat.raw_verified_points;
    } else if (cl.status === "pending" && (!cl.intake_stage || cl.intake_stage === "review")) {
      cat.pending_points += Number(cl.points_claimed || 0);
    }
  }
  const enrichedCategories = [...catMap.values()].map((c) => ({
    ...c,
    remaining_cap: Math.max(0, c.cap - c.verified_points),
  }));
  const groupMinimums = ruleSet?.group_minimums || {};
  const groupNames = [
    ...new Set([
      ...Object.keys(groupMinimums),
      ...enrichedCategories.map((c) => c.group_name),
    ]),
  ];
  const groups = groupNames.map((name) => {
    const cats = enrichedCategories.filter((c) => c.group_name === name);
    const verified = cats.reduce((a, c) => a + c.verified_points, 0);
    const pending = cats.reduce((a, c) => a + c.pending_points, 0);
    const minimum = Number(groupMinimums[name] || 0);
    return {
      name,
      verified,
      pending,
      minimum,
      gap: Math.max(0, minimum - verified),
      met: verified >= minimum,
    };
  });
  const verified_total = enrichedCategories.reduce(
    (a, c) => a + c.verified_points,
    0,
  );
  const pending_total = enrichedCategories.reduce(
    (a, c) => a + c.pending_points,
    0,
  );
  const total_required = Number(ruleSet?.total_required ?? 0);
  const gap = Math.max(0, total_required - verified_total);
  const eligible = !!ruleSet && gap === 0 && groups.every((g) => g.met);
  return {
    categories: enrichedCategories,
    groups,
    verified_total,
    pending_total,
    total_required,
    gap,
    eligible,
  };
}

async function renderPointsStatementPDF(res, { studentName, usn, department, institute, ruleSet, summary, verifiedClaims, statementCode }) {
  const doc = new PDFDocument({ margin: 48, size: "A4" });
  res.type("application/pdf");
  doc.pipe(res);
  doc
    .font(fileURLToPath(new URL("../assets/InstrumentSerif-Regular.ttf", import.meta.url)))
    .fontSize(26)
    .text("CerTrack · Activity Points Statement");
  doc
    .font(fileURLToPath(new URL("../assets/Inter-Regular.ttf", import.meta.url)))
    .fontSize(10)
    .moveDown(0.4)
    .text(`Student: ${studentName}${usn ? " (" + usn + ")" : ""}`)
    .text(`Institution: ${institute || "—"}   Department: ${department || "—"}`)
    .text(`Rule Set: ${ruleSet?.name || "Activity Points"} · Version ${ruleSet?.version || 1} · ${new Date().toISOString().slice(0,10)}`)
    .text(`Statement Verify Code: ${statementCode}`)
    .moveDown(0.6)
    .fontSize(13)
    .text(
      `Verified Total: ${summary.verified_total} / ${summary.total_required} pts   (Gap: ${summary.gap} pts)   Status: ${summary.eligible ? "Eligible" : "In progress"}`,
    )
    .moveDown(0.8);

  doc.fontSize(12).text("CATEGORY BREAKDOWN").moveDown(0.3);
  doc.fontSize(9.5);
  for (const c of summary.categories) {
    doc.text(
      `• [${c.group_name}] ${c.name}: ${c.verified_points} / ${c.cap} pts` +
        (c.pending_points ? ` (+${c.pending_points} pending)` : ""),
    );
  }

  doc.moveDown(0.8).fontSize(12).text("VERIFIED ACTIVITY RECORDS").moveDown(0.3);
  doc.fontSize(9.5);
  if (!verifiedClaims.length) {
    doc.text("No verified activity claims recorded yet.");
  } else {
    for (const cl of verifiedClaims) {
      doc.text(
        `• ${cl.title} — ${cl.organization || "—"} | ${cl.category_name} (${cl.level}) | +${cl.points_awarded} pts | ${cl.trust_level}${cl.verifier ? " by " + cl.verifier : ""} | Code: ${cl.verify_code}`,
      );
      doc.moveDown(0.25);
    }
  }
  doc.end();
}

export function installPassport(api, { route, fail, field }) {
  const cohortRule=matchingRule("p.details->>'institute'", "p.student_type", "p.admission_batch");
  api.get("/teacher/points-gaps",route(async(req,res)=>{
    const {rows}=await pool.query(`SELECT u.id,u.name,r.total_required target,
        COALESCE(SUM(c.points_awarded),0)::int verified
      FROM student_profiles p JOIN users u ON u.id=p.user_id
      JOIN LATERAL (${cohortRule}) r ON true
      LEFT JOIN claims c ON c.user_id=p.user_id AND c.status='approved'
      WHERE u.is_active AND ${visible("p.user_id","$1")}
      GROUP BY u.id,r.total_required HAVING COALESCE(SUM(c.points_awarded),0)<r.total_required
      ORDER BY r.total_required-COALESCE(SUM(c.points_awarded),0) DESC,u.name LIMIT 5`,[req.user.id]);
    res.json(rows);
  }));
  api.get("/admin/attention",route(async(_req,res)=>{
    const {rows}=await pool.query(`SELECT count(*) FILTER(WHERE trim(coalesce(p.department,''))='')::int missing_department,
      count(*) FILTER(WHERE r.id IS NULL)::int missing_rules,
      (SELECT count(*)::int FROM claims WHERE status='pending' AND intake_stage='review' AND created_at < now()-interval '7 days') old_claims,
      (SELECT count(*)::int FROM mail_queue WHERE sent=false) failed_email,
      (SELECT count(*)::int FROM claims) claims,
      (SELECT count(*)::int FROM certificates WHERE deleted_at IS NULL) certificates
      FROM users u LEFT JOIN student_profiles p ON p.user_id=u.id LEFT JOIN LATERAL (${cohortRule}) r ON true
      WHERE u.role='student' AND u.is_active`);
    res.json(rows[0]);
  }));
  // Student: get full Activity Passport
  api.get(
    "/student/passport",
    route(async (req, res) => {
      const { student, ruleSet, categories } = await resolveRuleSet(pool, req.user.id);
      const claims = (
        await pool.query(
          `SELECT c.*,rc.name category_name,rc.group_name,v.name verifier,lr.status leave_status
           FROM claims c
           JOIN rule_categories rc ON rc.id=c.category_id
           LEFT JOIN users v ON v.id=c.verified_by
           LEFT JOIN leave_requests lr ON lr.id=c.leave_request_id
           WHERE c.user_id=$1
           ORDER BY c.created_at DESC`,
          [req.user.id],
        )
      ).rows;
      const ledger = (
        await pool.query(
          `SELECT l.*,rc.name category_name,c.title claim_title
           FROM points_ledger l
           JOIN rule_categories rc ON rc.id=l.category_id
           JOIN claims c ON c.id=l.claim_id
           WHERE l.user_id=$1
           ORDER BY l.created_at DESC`,
          [req.user.id],
        )
      ).rows;
      const summary = computePassport(ruleSet, categories, claims);
      res.json({
        ruleSet,
        student: {
          admission_batch: student?.admission_batch || "2023",
          student_type: student?.student_type || "Regular",
          statement_code: student?.statement_code,
        },
        claims,
        ledger,
        summary,
      });
    }),
  );

  // Student: unified One Claim Form ("Do it once, count it everywhere")
  api.post(
    "/student/claims",
    upload,
    route(async (req, res) => {
      const b = req.body;
      const title = field(b, "title", true);
      const organization = field(b, "organization");
      const categoryId = uuid.parse(field(b, "category_id", true));
      const level = field(b, "level", true);
      const startDate = field(b, "start_date") || null;
      if(startDate) z.iso.date().parse(startDate);
      const endDate = field(b, "end_date") || startDate;
      if(endDate) z.iso.date().parse(endDate);
      const hours = z.coerce.number().int().min(0).max(10000).parse(b.hours || 0);
      const requestLeave = String(b.request_leave) === "true";
      const leaveType = field(b, "leave_type") || "Other";
      const isBackfill = String(b.is_backfill) === "true";
      const credentialId = field(b, "credential_id");
      const link = field(b, "link");
      if (isBackfill && !req.file && !link)
        fail(400, "Attach proof or enter a verification link for this past activity.");
      if (link && !/^https?:\/\//i.test(link))
        fail(400, "Use an http or https link");
      if (startDate && endDate && endDate < startDate)
        fail(400, "End date must be on or after start date");
      if (requestLeave && (!startDate || !endDate))
        fail(400, "Start and end dates are required when requesting leave");
      if (requestLeave && !req.user.email_verified)
        fail(403, "Verify your email before submitting leave requests");

      const file = await storeFile(req.file);
      try {
        const result = await transaction(async (db) => {
          await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
          const { ruleSet, categories } = await resolveRuleSet(db, req.user.id);
          const category = categories.find((c) => !c.historical && c.id === categoryId);
          if (!category || !ruleSet) fail(404, "Rule category missing");
          const pointsByLevel = category.points_by_level || {};
          if (!Object.hasOwn(pointsByLevel, level))
            fail(400, "Choose a valid achievement level for this category");
          const pointsClaimed = Number(pointsByLevel[level] || 0);

          const flags = [];
          if (category.min_hours > 0 && hours < category.min_hours)
            flags.push(`Below ${category.min_hours}h minimum (${hours}h logged)`);

          if (file?.hash) {
            const { rows: dupes } = await db.query(
              `SELECT id FROM certificates WHERE file_hash=$1 AND deleted_at IS NULL
               UNION ALL
               SELECT id FROM claims WHERE file_hash=$1 AND status<>'rejected' LIMIT 1`,
              [file.hash],
            );
            if (dupes.length) flags.push("Duplicate file hash detected");
          }

          const { rows: existingApproved } = await db.query(
            "SELECT coalesce(sum(points_awarded),0)::int used FROM claims WHERE user_id=$1 AND category_id=$2 AND status='approved'",
            [req.user.id, category.id],
          );
          if (existingApproved[0].used >= category.cap)
            flags.push("Category cap already reached");

          // 1. Insert Certificate Vault record
          const {
            rows: [cert],
          } = await db.query(
            `INSERT INTO certificates(user_id,name,organization,link,issue_date,credential_id,tags,file_url,file_name,file_size,file_type,file_hash,trust_level)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'Self-declared') RETURNING *`,
            [
              req.user.id,
              title,
              organization,
              link || null,
              endDate || startDate || null,
              credentialId || null,
              [category.group_name.toLowerCase(), level.toLowerCase()],
              file?.url || null,
              file?.name || null,
              file?.size || null,
              file?.type || null,
              file?.hash || null,
            ],
          );
          await logEvent(db, req.user.id, "certificate_added");

          // 2. Optionally create linked Leave Request using the exact same file
          let leave = null;
          if (requestLeave) {
            const {
              rows: [lr],
            } = await db.query(
              `INSERT INTO leave_requests(user_id,event_name,type,start_date,end_date,notes,file_url,file_name,file_size,file_type)
               VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
              [
                req.user.id,
                title,
                leaveType,
                startDate,
                endDate,
                field(b, "notes") || `${category.name} (${level})`,
                file?.url || null,
                file?.name || null,
                file?.size || null,
                file?.type || null,
              ],
            );
            await applyLeaveChecks(db,lr);
            leave = lr;
            await logEvent(db, req.user.id, "request_created");
            await recordActivity(db, lr, "new_request", "New request", lr.event_name);
          }

          // 3. Create Activity Claim
          const {
            rows: [claim],
          } = await db.query(
            `INSERT INTO claims(user_id,rule_set_id,category_id,title,organization,level,start_date,end_date,hours,file_url,file_name,file_size,file_type,file_hash,certificate_id,leave_request_id,points_claimed,flags,is_backfill,trust_level)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,'Self-declared') RETURNING *`,
            [
              req.user.id,
              ruleSet.id,
              category.id,
              title,
              organization,
              level,
              startDate,
              endDate,
              hours,
              file?.url || null,
              file?.name || null,
              file?.size || null,
              file?.type || null,
              file?.hash || null,
              cert.id,
              leave?.id || null,
              pointsClaimed,
              flags,
              isBackfill,
            ],
          );

          await audit(db, req, "claim_submitted", "claim", claim.id, {
            points_claimed: pointsClaimed,
            request_leave: requestLeave,
            is_backfill: isBackfill,
          });

          const stage = file || link ? "proof" : "planned";
          await db.query("UPDATE claims SET intake_stage=$2,rule_version=$3,category_cap=$4,minimum_hours=$5 WHERE id=$1",[claim.id,stage,ruleSet.version,category.cap,category.min_hours]);
          if(file || link) await db.query("INSERT INTO claim_files(claim_id,certificate_id,file_url,file_name,file_type,file_hash) VALUES($1,$2,$3,$4,$5,$6)",[claim.id,cert.id,file?.url,file?.name,file?.type,file?.hash]);
          return {...claim,intake_stage:stage};
        });
        res.status(201).json(result);
      } catch (e) {
        await removeFile(file);
        throw e;
      }
    }),
  );

  api.post("/student/claims/:id/proof",upload,route(async(req,res)=>{
    const id=uuid.parse(req.params.id);
    const file=await storeFile(req.file);
    if(!file) fail(400,"Choose a proof file.");
    try {
      await transaction(async db=>{
        const claim=(await db.query("SELECT * FROM claims WHERE id=$1 AND user_id=$2 FOR UPDATE",[id,req.user.id])).rows[0];
        if(!claim) fail(404,"Claim missing");
        if(claim.status==="approved" || claim.status==="pending" && (claim.intake_stage || "review")==="review") fail(409,"This claim is already under review or verified.");
        await db.query("INSERT INTO claim_files(claim_id,file_url,file_name,file_type,file_hash) VALUES($1,$2,$3,$4,$5)",[id,file.url,file.name,file.type,file.hash]);
        await db.query("UPDATE claims SET file_url=$2,file_name=$3,file_type=$4,file_hash=$5,file_size=$6,intake_stage='proof',status='pending' WHERE id=$1",[id,file.url,file.name,file.type,file.hash,file.size]);
        await db.query("UPDATE certificates SET file_url=$2,file_name=$3,file_type=$4,file_hash=$5,file_size=$6 WHERE id=$1",[claim.certificate_id,file.url,file.name,file.type,file.hash,file.size]);
        await audit(db,req,"attach_proof","claim",id);
      });
      res.sendStatus(204);
    } catch(e){await removeFile(file);throw e;}
  }));
  api.post("/student/claims/:id/submit",route(async(req,res)=>{
    const id=uuid.parse(req.params.id);
    await transaction(async db=>{
      const c=(await db.query("SELECT * FROM claims WHERE id=$1 AND user_id=$2 FOR UPDATE",[id,req.user.id])).rows[0];
      if(!c) fail(404,"Claim missing");
      if(c.status==="pending" && c.intake_stage==="review") return;
      if(c.status!=="pending" || c.intake_stage!=="proof") fail(409,"Add proof before submitting.");
      await db.query("UPDATE claims SET intake_stage='review' WHERE id=$1",[id]);
      await db.query(`INSERT INTO notifications(user_id,type,title,body,link)
        SELECT user_id,'new_claim','Activity waiting for review',$2,'/teacher/claims' FROM (${departmentSQL}) mentors`,[req.user.id,c.title]);
      await audit(db,req,"submit_for_review","claim",id);
    });
    res.sendStatus(204);
  }));
  // Student: edit a claim (editing a verified claim locks/returns it to review and reverses ledger points!)
  api.put(
    "/student/claims/:id",
    route(async (req, res) => {
      const id = uuid.parse(req.params.id);
      const title = field(req.body, "title", true);
      const organization = field(req.body, "organization");
      const hours = z.coerce.number().int().min(0).max(10000).parse(req.body.hours || 0);
      const updated = await transaction(async (db) => {
        const {
          rows: [c],
        } = await db.query(
          "SELECT * FROM claims WHERE id=$1 AND user_id=$2 FOR UPDATE",
          [id, req.user.id],
        );
        if (!c) fail(404, "Claim missing");
        const wasApproved = c.status === "approved";
        if (wasApproved && c.points_awarded > 0) {
          await db.query(
            "INSERT INTO points_ledger(user_id,claim_id,category_id,points_delta,reason,verifier_name) VALUES($1,$2,$3,$4,$5,$6)",
            [
              req.user.id,
              c.id,
              c.category_id,
              -c.points_awarded,
              "Edited verified claim — returned to review",
              req.user.name,
            ],
          );
        }
        const {
          rows: [next],
        } = await db.query(
          `UPDATE claims SET title=$1,organization=$2,hours=$3,intake_stage=CASE WHEN status='approved' THEN 'review' WHEN intake_stage='planned' THEN 'planned' ELSE 'proof' END,status='pending',trust_level='Self-declared',points_awarded=0,verified_by=NULL,verified_at=NULL WHERE id=$4 RETURNING *`,
          [title, organization, hours, c.id],
        );
        if (c.certificate_id) {
          await db.query(
            "UPDATE certificates SET name=$1,organization=$2,trust_level='Self-declared',verified_by=NULL,verified_at=NULL WHERE id=$3",
            [title, organization, c.certificate_id],
          );
        }
        await audit(db, req, "edit_claim", "claim", c.id, { returned_to_review: wasApproved });
        return next;
      });
      res.json(updated);
    }),
  );

  // Student: edit certificate (if Faculty-verified, resets to Self-declared and reverses linked claim)
  api.put(
    "/student/certificates/:id",
    route(async (req, res) => {
      const id = uuid.parse(req.params.id);
      const name = field(req.body, "name", true);
      const organization = field(req.body, "organization");
      const credentialId = field(req.body, "credential_id");
      const updated = await transaction(async (db) => {
        const {
          rows: [cert],
        } = await db.query(
          "SELECT * FROM certificates WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL FOR UPDATE",
          [id, req.user.id],
        );
        if (!cert) fail(404, "Certificate missing");
        const wasVerified = cert.trust_level !== "Self-declared";
        const {
          rows: [next],
        } = await db.query(
          "UPDATE certificates SET name=$1,organization=$2,credential_id=$3,trust_level='Self-declared',verified_by=NULL,verified_at=NULL WHERE id=$4 RETURNING *",
          [name, organization, credentialId || null, cert.id],
        );
        const { rows: linked } = await db.query(
          "SELECT * FROM claims WHERE certificate_id=$1 AND status='approved' FOR UPDATE",
          [cert.id],
        );
        for (const cl of linked) {
          if (cl.points_awarded > 0) {
            await db.query(
              "INSERT INTO points_ledger(user_id,claim_id,category_id,points_delta,reason,verifier_name) VALUES($1,$2,$3,$4,$5,$6)",
              [
                req.user.id,
                cl.id,
                cl.category_id,
                -cl.points_awarded,
                "Certificate edited — returned to review",
                req.user.name,
              ],
            );
          }
          await db.query(
            "UPDATE claims SET title=$1,organization=$2,intake_stage='review',status='pending',trust_level='Self-declared',points_awarded=0,verified_by=NULL,verified_at=NULL WHERE id=$3",
            [name, organization, cl.id],
          );
        }
        await audit(db, req, "edit_certificate", "certificate", cert.id, {
          returned_to_review: wasVerified,
        });
        return next;
      });
      res.json(updated);
    }),
  );

  // Student: backfill existing certificates into Activity Claims
  api.post(
    "/student/claims/import",
    route(async (req, res) => {
      const rawIds = Array.isArray(req.body.certificate_ids)
        ? req.body.certificate_ids
        : field(req.body, "certificate_ids", true)
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
      const ids = z.array(uuid).min(1).max(50).parse(rawIds);
      const categoryId = uuid.parse(field(req.body, "category_id", true));
      const level = field(req.body, "level", true);
      const hours = z.coerce.number().int().min(0).max(10000).parse(req.body.hours || 0);
      const created = await transaction(async (db) => {
        const { ruleSet, categories } = await resolveRuleSet(db, req.user.id);
        const category = categories.find((c) => !c.historical && c.id === categoryId);
        if (!category || !ruleSet) fail(404, "Rule category missing");
        const pts = Number((category.points_by_level || {})[level] || 0);
        if (!Object.hasOwn(category.points_by_level || {}, level))
          fail(400, "Invalid level");
        const out = [];
        for (const certId of new Set(ids)) {
          const {
            rows: [cert],
          } = await db.query(
            "SELECT * FROM certificates WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL FOR UPDATE",
            [certId, req.user.id],
          );
          if (!cert) continue;
          const { rows: exists } = await db.query(
            "SELECT 1 FROM claims WHERE certificate_id=$1 AND status<>'rejected'",
            [certId],
          );
          if (exists.length) continue;
          const {
            rows: [cl],
          } = await db.query(
            `INSERT INTO claims(user_id,rule_set_id,category_id,title,organization,level,start_date,end_date,hours,file_url,file_name,file_size,file_type,file_hash,certificate_id,points_claimed,is_backfill,trust_level)
             VALUES($1,$2,$3,$4,$5,$6,$7,$7,$8,$9,$10,$11,$12,$13,$14,$15,true,'Self-declared') RETURNING *`,
            [
              req.user.id,
              ruleSet.id,
              category.id,
              cert.name,
              cert.organization || "",
              level,
              cert.issue_date || null,
              hours,
              cert.file_url,
              cert.file_name,
              cert.file_size,
              cert.file_type,
              cert.file_hash,
              cert.id,
              pts,
            ],
          );
          await db.query("UPDATE claims SET intake_stage='proof',rule_version=$2,category_cap=$3,minimum_hours=$4 WHERE id=$1",[cl.id,ruleSet.version,category.cap,category.min_hours]);
          await db.query("INSERT INTO claim_files(claim_id,certificate_id,file_url,file_name,file_type,file_hash) VALUES($1,$2,$3,$4,$5,$6)",[cl.id,cert.id,cert.file_url,cert.file_name,cert.file_type,cert.file_hash]);
          await audit(db,req,"import_activity","claim",cl.id,{certificate_id:cert.id});
          out.push(cl);
        }
        return out;
      });
      res.status(201).json({ count: created.length, claims: created });
    }),
  );

  async function issueStatement(req,res,userId) {
    const result = await transaction(async db=>{
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const data=await statementData(db,userId);
      if(!data.ruleSet) fail(409,"Your institution needs to publish matching rules first.");
      const {rows:[issued]}=await db.query("INSERT INTO passport_statements(user_id,signature,rule_version) VALUES($1,$2,$3) RETURNING code",[userId,data.signature,data.ruleSet.version]);
      return {...data,code:issued.code};
    });
    const {profile,ruleSet,categories,claims,code}=result;
    await renderPointsStatementPDF(res,{studentName:profile.name,usn:profile.details?.roll_number,department:profile.department,institute:profile.details?.institute,ruleSet,summary:computePassport(ruleSet,categories,claims),verifiedClaims:claims,statementCode:code});
  }
  // Student: Points Statement PDF
  api.get(
    "/student/passport.pdf",
    route(async (req, res) => {
      await issueStatement(req,res,req.user.id);
    }),
  );

  async function checks(db,c) {
    const other=(await db.query(`SELECT id,category_id,points_awarded,points_claimed,
      lower(trim(title))=lower(trim($3)) AND lower(trim(organization))=lower(trim($4))
        AND start_date IS NOT DISTINCT FROM $5::date AS same_event
      FROM claims WHERE user_id=$1 AND id<>$2 AND status='approved'`,[c.user_id,c.id,c.title,c.organization,c.start_date])).rows;
    const matches=other.filter(row=>row.same_event);
    const used=other.filter(row=>row.category_id===c.category_id && !row.same_event).reduce((total,row)=>total+row.points_awarded,0);
    const points=Math.max(0,Math.min(c.points_claimed,c.effective_cap-used));
    const duplicate=c.file_hash && (await db.query(`SELECT 1 FROM claims WHERE id<>$1 AND file_hash=$2 UNION ALL
      SELECT 1 FROM certificates WHERE id IS DISTINCT FROM $3 AND file_hash=$2 AND deleted_at IS NULL UNION ALL
      SELECT 1 FROM claim_files WHERE claim_id<>$1 AND file_hash=$2 LIMIT 1`,[c.id,c.file_hash,c.certificate_id])).rowCount;
    const flags=[];
    if(duplicate) flags.push("This proof file appears on another record.");
    if(matches.length) flags.push("A level for this event was already verified.");
    if(points<c.points_claimed) flags.push("The category cap limits this award.");
    if(c.hours<c.effective_hours) flags.push("Minimum hours have not been met.");
    if(!c.file_url && !c.evidence_link && !c.is_backfill) flags.push("Supporting proof is missing.");
    return {points,flags,matches};
  }
  // Teacher: claims review queue
  api.get(
    "/teacher/claims",
    route(async (req, res) => {
      const status = req.query.status || "pending";
      if (!["pending", "approved", "rejected", "revoked"].includes(status))
        fail(400, "Invalid status");
      const rows = (
        await pool.query(
          `SELECT c.*,u.name student,sp.details->>'roll_number' usn,rc.name category_name,rc.group_name,coalesce(c.category_cap,rc.cap) category_cap,
             v.name verifier,lr.status leave_status,coalesce(c.category_cap,rc.cap) effective_cap,
             coalesce(c.minimum_hours,rc.min_hours) effective_hours,cert.link evidence_link,rc.required_evidence
           FROM claims c LEFT JOIN certificates cert ON cert.id=c.certificate_id
           JOIN users u ON u.id=c.user_id
           JOIN student_profiles sp ON sp.user_id=c.user_id
           JOIN rule_categories rc ON rc.id=c.category_id
           LEFT JOIN users v ON v.id=c.verified_by
           LEFT JOIN leave_requests lr ON lr.id=c.leave_request_id
           WHERE c.status=$1 AND ($1<>'pending' OR coalesce(c.intake_stage,'review')='review') AND ${visible("c.user_id", "$2")}
           ORDER BY c.created_at ASC`,
          [status, req.user.id],
        )
      ).rows;
      for(const c of rows) if(c.status==="pending") c.flags=(await checks(pool,c)).flags;
      res.json(rows);
    }),
  );

  // Teacher: approve / reject / revoke claim
  async function decide(db,req,id,action,remark,bulk=false) {
      if (!["approve","reject","revoke"].includes(action)) fail(400,"Invalid decision");
      if(action!=="approve" && !remark) fail(400,"A reason is required.");

        const {
          rows: [cl],
        } = await db.query(
          `SELECT c.*,coalesce(c.category_cap,rc.cap) effective_cap,coalesce(c.minimum_hours,rc.min_hours) effective_hours,cert.link evidence_link
           FROM claims c LEFT JOIN certificates cert ON cert.id=c.certificate_id
           JOIN rule_categories rc ON rc.id=c.category_id
           WHERE c.id=$1 AND ${visible("c.user_id", "$2")} FOR UPDATE OF c`,
          [id, req.user.id],
        );
        if (!cl) fail(404, "Claim missing");
        if (action === "revoke" && cl.status !== "approved")
          fail(400, "Only approved claims can be revoked");
        if (action !== "revoke" && (cl.status !== "pending" || (cl.intake_stage || "review") !== "review"))
          fail(400, "Claim is no longer pending");

        if (action === "approve") {
          await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[cl.user_id]);
          const {points:awarded,flags,matches}=await checks(db,cl);
          if(bulk && flags.length) fail(409,"Warnings need individual review.");
          if(cl.hours<cl.effective_hours || (!cl.file_url && !cl.evidence_link && !cl.is_backfill)) fail(409,"Send back for the required evidence or hours.");
          if(matches.some(m=>m.points_claimed>=cl.points_claimed)) fail(409,"This event already has the same or a higher verified level.");
          for(const previous of matches) await decide(db,req,previous.id,"revoke","Replaced by a higher level for the same event.");
          const {
            rows: [next],
          } = await db.query(
            `UPDATE claims SET status='approved',trust_level='Faculty-verified',points_awarded=$1,remark=$2,verified_by=$3,verified_at=now(),revoked_at=NULL,revoke_reason=NULL WHERE id=$4 RETURNING *`,
            [awarded, remark, req.user.id, cl.id],
          );
          if (awarded > 0) {
            await db.query(
              "INSERT INTO points_ledger(user_id,claim_id,category_id,points_delta,reason,verifier_id,verifier_name) VALUES($1,$2,$3,$4,$5,$6,$7)",
              [cl.user_id, cl.id, cl.category_id, awarded, `Approved: ${cl.title}`, req.user.id, req.user.name],
            );
          }
          if (cl.certificate_id) {
            await db.query(
              "UPDATE certificates SET trust_level='Faculty-verified',verified_by=$1,verified_at=now(),revoked_at=NULL,revoke_reason=NULL WHERE id=$2",
              [req.user.id, cl.certificate_id],
            );
          }
          await db.query(
            "INSERT INTO notifications(user_id,type,title,body,link) VALUES($1,'claim_approved',$2,$3,'/student/passport')",
            [cl.user_id, "Activity claim verified", `${cl.title} (+${awarded} pts)`],
          );
          await audit(db, req, "approve_claim", "claim", cl.id, { points_awarded: awarded });
          return next;
        }

        if (action === "reject") {
          const {
            rows: [next],
          } = await db.query(
            "UPDATE claims SET status='rejected',remark=$1,verified_by=$2,verified_at=now() WHERE id=$3 RETURNING *",
            [remark, req.user.id, cl.id],
          );
          await db.query(
            "INSERT INTO notifications(user_id,type,title,body,link) VALUES($1,'claim_rejected','Activity claim rejected',$2,'/student/passport')",
            [cl.user_id, `${cl.title} — ${remark}`],
          );
          await audit(db, req, "reject_claim", "claim", cl.id, { remark });
          return next;
        }

        // revoke
        if (cl.points_awarded > 0) {
          await db.query(
            "INSERT INTO points_ledger(user_id,claim_id,category_id,points_delta,reason,verifier_id,verifier_name) VALUES($1,$2,$3,$4,$5,$6,$7)",
            [cl.user_id, cl.id, cl.category_id, -cl.points_awarded, `Revoked: ${remark}`, req.user.id, req.user.name],
          );
        }
        const {
          rows: [next],
        } = await db.query(
          "UPDATE claims SET status='revoked',trust_level='Self-declared',points_awarded=0,revoked_by=$1,revoked_at=now(),revoke_reason=$2 WHERE id=$3 RETURNING *",
          [req.user.id, remark, cl.id],
        );
        if (cl.certificate_id) {
          await db.query(
            "UPDATE certificates SET trust_level='Self-declared',revoked_by=$1,revoked_at=now(),revoke_reason=$2 WHERE id=$3",
            [req.user.id, remark, cl.certificate_id],
          );
        }
        await db.query(
          "INSERT INTO notifications(user_id,type,title,body,link) VALUES($1,'claim_revoked','Verification revoked',$2,'/student/passport')",
          [cl.user_id, `${cl.title} — ${remark}`],
        );
        await audit(db, req, "revoke_claim", "claim", cl.id, { reason: remark });
        return next;
  }
  api.post("/teacher/claims/bulk/verify",route(async(req,res)=>{
    const ids=z.array(uuid).min(1).max(50).parse(String(req.body.ids || "").split(","));
    await transaction(async db=>{
      for(const id of [...new Set(ids)].sort()) await decide(db,req,id,"approve","",true);
    });
    res.sendStatus(204);
  }));
  api.post("/teacher/claims/:id/:action",route(async(req,res)=>{
    const updated=await transaction(db=>decide(db,req,uuid.parse(req.params.id),req.params.action,field(req.body,"remark")));
    res.json(updated);
  }));

  // Teacher: student passport PDF
  api.get(
    "/teacher/students/:id/passport.pdf",
    route(async (req, res) => {
      const studentId = uuid.parse(req.params.id);
      const {
        rows: [profile],
      } = await pool.query(
        `SELECT u.name,p.department,p.details,p.statement_code
         FROM users u JOIN student_profiles p ON p.user_id=u.id
         WHERE u.id=$1 AND ${visible("u.id", "$2")}`,
        [studentId, req.user.id],
      );
      if (!profile) fail(404, "Student missing");
      await issueStatement(req,res,studentId);
    }),
  );

  // Admin: Configurable Rules Engine
  api.get(
    "/admin/rules",
    route(async (req, res) => {
      const sets = (await pool.query("SELECT * FROM rule_sets ORDER BY created_at ASC")).rows;
      const cats = (await pool.query("SELECT * FROM rule_categories ORDER BY group_name, name")).rows;
      res.json(
        sets.map((s) => ({
          ...s,
          categories: cats.filter((c) => c.rule_set_id === s.id),
        })),
      );
    }),
  );

  api.post("/admin/rules/publish",route(async(req,res)=>res.status(201).json(await publishRules(req,fail))));
  // Admin: Accreditation export by year, department, category
  api.get(
    "/admin/export/accreditation/:format",
    route(async (req, res) => {
      const format = z.enum(["csv", "pdf"]).parse(req.params.format);
      const { rows } = await pool.query(
        `SELECT coalesce(sp.admission_batch,'Unassigned') admission_batch,coalesce(sp.department,'—') department,
                rc.group_name,rc.name category,count(*)::int verified_claims,
                coalesce(sum(c.points_awarded),0)::int total_points
         FROM claims c
         JOIN student_profiles sp ON sp.user_id=c.user_id
         JOIN rule_categories rc ON rc.id=c.category_id
         WHERE c.status='approved'
         GROUP BY 1,2,3,4
         ORDER BY 1 DESC, 2, 3, 4`,
      );
      await audit(pool, req, "export", "accreditation", null, { format });
      res.attachment("certrack-accreditation." + format);
      if (format === "pdf") {
        const doc = new PDFDocument({ margin: 44 });
        doc.pipe(res);
        doc.fontSize(20).text("CerTrack · Accreditation Activity Report").moveDown().fontSize(10);
        for (const r of rows) {
          doc.text(
            `Batch ${r.admission_batch} | ${r.department} | ${r.group_name} — ${r.category} | ${r.verified_claims} verified | ${r.total_points} pts`,
          );
        }
        doc.end();
      } else {
        const csv = (v) => '"' + String(v ?? "").replaceAll('"', '""') + '"';
        const header = "admission_batch,department,group_name,category,verified_claims,total_points\r\n";
        const body = rows.map((r) => [r.admission_batch, r.department, r.group_name, r.category, r.verified_claims, r.total_points].map(csv).join(",")).join("\r\n");
        res.send(header + body);
      }
    }),
  );
}
