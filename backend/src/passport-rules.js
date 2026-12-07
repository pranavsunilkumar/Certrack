import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import { pool, transaction } from "./db.js";
import { audit } from "./workflow.js";

const name = z.string().trim().min(1).max(200);
const integer = z.number().int().min(0).max(10000);
const category = z.object({
  id: z.string().uuid().optional(), name, group_name: name, cap: integer,
  min_hours: integer, required_evidence: name,
  points_by_level: z.record(name,integer).refine(v => Object.keys(v).length > 0),
});
const definition = z.object({
  id: z.string().uuid().optional(), version: integer,
  name, institution: name, admission_batch: name, student_type: z.enum(["Regular","Lateral Entry"]),
  total_required: integer.positive(), group_minimums: z.record(name,integer),
  categories: z.array(category).min(1).max(100),
});

export async function publishRules(req, fail) {
  let input;
  try {input=JSON.parse(req.body.definition);} catch {fail(400,"Invalid rule definition.");}
  const spec = definition.parse(input);
  return transaction(async db => {
    await db.query("SELECT pg_advisory_xact_lock(172924311)");
    const id = spec.id || randomUUID();
    const old = (await db.query("SELECT * FROM rule_sets WHERE id=$1 FOR UPDATE",[id])).rows[0];
    if ((old?.version || 0) !== spec.version) fail(409,"Rules changed. Reload the preview.");
    const oldCats = (await db.query("SELECT * FROM rule_categories WHERE rule_set_id=$1",[id])).rows;
    if (oldCats.some(c => !spec.categories.some(n => n.id === c.id))) fail(400,"Keep existing categories to preserve activity history.");
    if (spec.categories.some(c => c.id && !oldCats.some(o => o.id === c.id))) fail(400,"Category belongs to different rules.");
    if (new Set(spec.categories.filter(c=>c.id).map(c=>c.id)).size !== spec.categories.filter(c=>c.id).length) fail(400,"Duplicate category.");
    const groups = new Set(spec.categories.map(c=>c.group_name));
    if (Object.keys(spec.group_minimums).some(g=>!groups.has(g))) fail(400,"Each minimum needs a matching category group.");
    const params=[id,spec.name,spec.institution,spec.admission_batch,spec.student_type,spec.total_required,spec.group_minimums,spec.version+1];
    const conflict=(await db.query("SELECT 1 FROM rule_sets WHERE id<>$1 AND lower(institution)=lower($2) AND admission_batch=$3 AND student_type=$4 AND is_active",[id,spec.institution,spec.admission_batch,spec.student_type])).rowCount;
    if(conflict) fail(409,"This cohort already has rules. Edit its existing rule set.");
    if(old) {
      await db.query("INSERT INTO passport_rule_versions(rule_set_id,version,definition) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",[id,old.version,{...old,categories:oldCats}]);
    }
    await db.query(`INSERT INTO rule_sets(id,name,institution,admission_batch,student_type,total_required,group_minimums,version) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT(id) DO UPDATE SET name=$2,institution=$3,admission_batch=$4,student_type=$5,total_required=$6,group_minimums=$7,version=$8,is_active=true`,params);
    for(const c of spec.categories) {
      c.id ||= randomUUID();
      await db.query(`INSERT INTO rule_categories(id,rule_set_id,name,group_name,cap,min_hours,required_evidence,points_by_level) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
        ON CONFLICT(id) DO UPDATE SET name=$3,group_name=$4,cap=$5,min_hours=$6,required_evidence=$7,points_by_level=$8`,
        [c.id,id,c.name,c.group_name,c.cap,c.min_hours,c.required_evidence,c.points_by_level]);
    }
    await db.query("INSERT INTO passport_rule_versions(rule_set_id,version,definition,published_by) VALUES($1,$2,$3,$4)",[id,spec.version+1,{...spec,id,version:spec.version+1},req.user.id]);
    await audit(db,req,"publish_rules","rule_set",id,{version:spec.version+1});
    return {id,version:spec.version+1};
  });
}

export async function statementData(db,userId) {
  const profile=(await db.query("SELECT u.name,p.details,p.department,p.student_type,p.admission_batch FROM student_profiles p JOIN users u ON u.id=p.user_id WHERE p.user_id=$1",[userId])).rows[0];
  const {ruleSet,categories}=await resolveRuleSet(db,userId);
  const claims=(await db.query(`SELECT c.*,rc.name category_name,v.name verifier FROM claims c JOIN rule_categories rc ON rc.id=c.category_id
    LEFT JOIN users v ON v.id=c.verified_by WHERE c.user_id=$1 AND c.status='approved' ORDER BY c.id`,[userId])).rows;
  const signature=createHash("sha256").update(JSON.stringify([profile.name,profile.department,profile.details?.roll_number,profile.details?.institute,ruleSet?.id,ruleSet?.version,claims.map(c=>[c.id,c.title,c.organization,c.category_name,c.level,c.points_awarded,c.verified_at,c.verifier])])).digest("hex");
  return {profile,ruleSet,categories,claims,signature};
}
export async function checkStatement(code) {
  const entry=(await pool.query("SELECT s.* FROM passport_statements s JOIN users u ON u.id=s.user_id AND u.is_active WHERE code=$1",[code])).rows[0];
  if(!entry) return null;
  const {signature}=await statementData(pool,entry.user_id);
  return {kind:"statement",current:signature===entry.signature,issued_at:entry.issued_at,rule_version:entry.rule_version};
}

// Shared cohort selection keeps Home and the Passport on the same published rules.
export const matchingRule = (institution, type, batch) => `SELECT * FROM rule_sets r WHERE is_active AND lower(institution)=lower(${institution}) AND student_type=${type} AND admission_batch IN (${batch},'All')
    AND (id<>'11111111-1111-4111-8111-111111111101' OR EXISTS(SELECT 1 FROM passport_rule_versions v WHERE v.rule_set_id=r.id AND v.version=r.version))
    ORDER BY (admission_batch=${batch}) DESC,version DESC,id LIMIT 1`;

export async function resolveRuleSet(db,userId) {
  const student=(await db.query("SELECT details->>'institute' institute,admission_batch,student_type,statement_code,department FROM student_profiles WHERE user_id=$1",[userId])).rows[0];
  const ruleSet=(await db.query(matchingRule("$1","$2","$3"),[student?.institute,student?.student_type,student?.admission_batch])).rows[0] || null;
  const categories=(await db.query(`SELECT rc.*, (rc.rule_set_id IS DISTINCT FROM $1) historical FROM rule_categories rc WHERE rc.rule_set_id=$1 OR EXISTS(
    SELECT 1 FROM claims c WHERE c.category_id=rc.id AND c.user_id=$2 AND c.status='approved') ORDER BY historical,group_name,name`,[ruleSet?.id || null,userId])).rows;
  return {student,ruleSet,categories};
}
