import { demoKey, seedDemo } from "./demo/seed";
import {
  demoFeatures,
  unhandled,
  notice,
  eligibleTeachers,
} from "./demo-features";
import type { User, RecordItem, Fields, Point, Session } from "./data";
export type Owned = RecordItem & { user_id: string };
export type DemoRuleSet = {
  id: string;
  institution: string;
  name: string;
  admission_batch: string;
  student_type: "Regular" | "Lateral Entry";
  total_required: number;
  group_minimums: Record<string, number>;
  version?: number;
  is_active: boolean;
};
export type DemoRuleCategory = {
  id: string;
  rule_set_id: string;
  group_name: string;
  name: string;
  points_by_level: Record<string, number>;
  cap: number;
  min_hours: number;
  required_evidence: string;
};
export type DemoClaim = {
  intake_stage?: "planned" | "proof" | "review";
  rule_version?: number;
  category_cap?: number;
  minimum_hours?: number;
  id: string;
  user_id: string;
  rule_set_id: string;
  category_id: string;
  title: string;
  organization: string;
  level: string;
  start_date?: string;
  end_date?: string;
  hours: number;
  file_url?: string;
  file_name?: string;
  file_type?: string;
  file_size?: string;
  file_hash?: string;
  certificate_id?: string;
  leave_request_id?: string;
  status: "pending" | "approved" | "rejected" | "revoked";
  trust_level: "Self-declared" | "Faculty-verified" | "Issuer-verified";
  points_claimed: number;
  points_awarded: number;
  flags?: string[];
  remark?: string;
  verified_by?: string;
  verifier?: string;
  verified_at?: string;
  revoked_at?: string;
  revoke_reason?: string;
  is_backfill?: boolean;
  verify_code: string;
  created_at: string;
};
export type DemoLedgerEntry = {
  id: string;
  user_id: string;
  claim_id: string;
  category_id: string;
  points_delta: number;
  reason: string;
  verifier_name: string;
  created_at: string;
};
export type Store = {
  statements?: Record<string,{user_id:string; signature:string; issued_at:string; rule_version:number}>;
  rule_versions?: (DemoRuleSet & {categories:DemoRuleCategory[]})[];
  claim_files?: {claim_id:string;file_url?:string;file_hash?:string;certificate_id?:string}[];
  notices?: Fields[];
  feed?: Fields[];
  pins?: Record<string, string[]>;
  deleted?: { kind: string; row: Owned | RecordItem }[];
  rule_sets?: DemoRuleSet[];
  rule_categories?: DemoRuleCategory[];
  claims?: DemoClaim[];
  points_ledger?: DemoLedgerEntry[];
  users: User[];
  profiles: Record<string, Fields>;
  certificates: Owned[];
  requests: Owned[];
  institutes: RecordItem[];
  events: { kind: string; user_id: string; at: string }[];
};
const key = demoKey;
const now = () => new Date().toISOString();
const uid = () => crypto.randomUUID();
function save(db: Store) {
  localStorage.setItem(key, JSON.stringify(db));
}
function database(): Store {
  const existing = localStorage.getItem(key);
  const db:Store = existing ? JSON.parse(existing) : seedDemo();
  const sample=db.rule_sets?.find(r=>r.id==="11111111-1111-4111-8111-111111111101");
  if(sample && !db.rule_sets?.some(r=>r.id==="sample-lateral")) {
    db.rule_sets!.push({...sample,id:"sample-lateral",student_type:"Lateral Entry",total_required:75});
    const cats=db.rule_categories || [];
    cats.push(...cats.filter(c=>c.rule_set_id===sample.id).map(c=>({...c,id:c.id+"-lateral",rule_set_id:"sample-lateral"})));
  } else if(existing) return db;
  save(db);
  return db;
}
export function canReadDemoFile(user:User,path:string) {
  const db=database();
  return [...db.certificates,...db.requests,...(db.claims || [])].some(r=>
    (r.file_url===path || ("thumbnail_url" in r && r.thumbnail_url===path)) &&
    (user.role==="admin" || r.user_id===user.id || (user.role==="teacher" && eligibleTeachers(db,r.user_id).some(t=>t.id===user.id))));
}
export async function resetDemo() {
  await (await import("./demo/files")).removeFiles();
  save(seedDemo());
}
export function demoLogin(body: Fields): Session {
  const db = database(),
    user = db.users.find(
      (u) =>
        u.email === body.email.trim().toLowerCase() && u.role === body.role,
    );
  if (!user || user.is_active === false || body.password !== "CerTrackDemo12!")
    throw new Error(
      "API unreachable. Use the demo credentials below to explore offline.",
    );
  db.events.push({ kind: "login", user_id: user.id, at: now() });
  save(db);
  const claims = { ...user, exp: Math.floor(Date.now() / 1000) + 604800 };
  const payload = btoa(
    Array.from(new TextEncoder().encode(JSON.stringify(claims)), (c) =>
      String.fromCharCode(c),
    ).join(""),
  );
  return { token: "demo." + payload + ".local", user, demo: true };
}
function counts(values: string[]): Point[] {
  const map = new Map<string, number>();
  values.forEach((v) => map.set(v, (map.get(v) || 0) + 1));
  return [...map]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, value]) => ({ label, value }));
}
export function demoApi(
  user: User,
  path: string,
  method: string,
  b: Fields = {},
): unknown {
  const db = database(),
    url = new URL(path, "https://demo.local"),
    [, role, kind, id, action] = url.pathname.split("/"),
    q = url.searchParams;
  const extra = demoFeatures(db, user, url, method, b, () => save(db));
  if (extra !== unhandled) return extra;
  if (role !== user.role) throw new Error("Role does not have access");
  const own = (row: Owned) => row.user_id === user.id;
  const event = (kind: string) =>
    db.events.push({ kind, user_id: user.id, at: now() });
  const finish = (value: unknown) => {
    save(db);
    return value;
  };
  const linked=new Map((db.claims||[]).map(c=>[c.leave_request_id,c]));
  const requests = db.requests.map((r) => ({
    activity_status:linked.get(r.id)?.status,activity_points:linked.get(r.id)?.points_awarded,
    ...r,
    student: db.profiles[r.user_id]?.name,
  }));
  if (kind === "profile") {
    if (method === "PUT") {
      if(role==="teacher" && b.department!==undefined && b.department.toLowerCase()!==db.profiles[user.id].department.toLowerCase())throw Error("Ask an admin to assign your review department.");
      db.profiles[user.id] = { ...db.profiles[user.id], ...b };
      db.users.find((u) => u.id === user.id)!.name = b.name;
      return finish(b);
    }
    return db.profiles[user.id];
  }
  if (role === "student" && kind === "certificates") {
    if (method === "GET")
      return db.certificates
        .filter(own)
        .filter(
          (r) =>
            (r.name + " " + r.organization)
              .toLowerCase()
              .includes((q.get("q") || "").toLowerCase()) &&
            (!q.get("tag") || r.tags?.includes(q.get("tag")!)),
        );
    if (method === "DELETE")
      db.certificates = db.certificates.filter((r) => !(r.id === id && own(r)));
    else {
      db.certificates.unshift({
        ...b,
        tags: (b.tags || "")
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean),
        trust_level: "Self-declared",
        verify_code: uid(),
        id: uid(),
        user_id: user.id,
        created_at: now(),
      });
      event("certificate_added");
    }
    return finish(null);
  }
  if (kind === "requests") {
    if (role === "student") {
      if (method === "GET") return requests.filter(own);
      if (
        !b.event_name?.trim() ||
        !b.start_date ||
        !b.end_date ||
        b.end_date < b.start_date
      )
        throw new Error("Check your event name and dates");
      db.requests.unshift({
        ...b,
        id: uid(),
        user_id: user.id,
        status: "pending",
        created_at: now(),
      });
      const r = db.requests[0],
        days =
          1 + (Date.parse(b.end_date) - Date.parse(b.start_date)) / 86400000;
      r.flags = [
        ...(days > 7 ? ["Longer than seven days"] : []),
        ...(requests.some(
          (other) =>
            own(other) &&
            other.status !== "rejected" &&
            other.start_date! <= b.end_date &&
            other.end_date! >= b.start_date,
        )
          ? ["Overlaps another request"]
          : []),
      ];
      const balance = demoFeatures(
        db,
        user,
        new URL("https://demo.local/student/balance"),
        "GET",
        {},
        () => {},
      ) as { used: number; day_limit: number };
      r.balance_warning = balance.used + days > balance.day_limit;
      for (const t of eligibleTeachers(db, user.id))
        notice(db, t.id, "New request", b.event_name, "/teacher");
      event("request_created");
      return finish(null);
    }
    if (method === "GET") {
      const filtered = requests.filter(
        (r) => !q.get("status") || r.status === q.get("status"),
      );
      if (role === "teacher")
        return filtered
          .filter(
            (r) =>
              eligibleTeachers(db, r.user_id).some((t) => t.id === user.id) &&
              r.student
                ?.toLowerCase()
                .includes((q.get("q") || "").toLowerCase()) &&
              (!q.get("type") || r.type === q.get("type")) &&
              (!q.get("from") || r.end_date! >= q.get("from")!) &&
              (!q.get("to") || r.start_date! <= q.get("to")!),
          )
          .map((r) => ({
            ...r,
            can_override:
              !!user.is_hod &&
              r.approver !== user.name &&
              r.status !== "pending" &&
              !r.overridden_at &&
              db.profiles[user.id].department ===
                db.profiles[r.user_id].department,
          }));
      const page = Number(q.get("page") || 1),
        limit = Math.min(100, Number(q.get("limit") || 20));
      return {
        rows: filtered.slice((page - 1) * limit, page * limit),
        total: filtered.length,
        page,
        limit,
      };
    }
    const row = db.requests.find((r) => r.id === id);
    if (role === "admin" && row?.status === "approved" && action === "notify") {
      row.mail_sent = true;
      return finish(null);
    }
    if (
      role === "teacher" &&
      row?.status === "pending" &&
      (action === "approve" || action === "reject")
    ) {
      row.status = action === "approve" ? "approved" : "rejected";
      row.approver = db.profiles[user.id].name;
      row.decided_at = now();
      event("request_" + row.status);
      return finish(null);
    }
    throw new Error("Request is no longer available for this action");
  }
  if (role === "teacher" && kind === "students")
    return db.users
      .filter(
        (u) =>
          u.role === "student" &&
          eligibleTeachers(db, u.id).some((t) => t.id === user.id),
      )
      .map((u) => ({
        ...u,
        ...db.profiles[u.id],
        certificates: db.certificates.filter((r) => r.user_id === u.id).length,
        requests: requests.filter((r) => r.user_id === u.id).length,
      }));
  if (role === "admin") {
    if (kind === "users")
      return db.users.filter((u) => u.role === q.get("role"));
    if (kind === "institutes") {
      if (method === "GET") return db.institutes;
      if (method === "POST") {
        if (db.institutes.some((i) => i.name === b.name.trim()))
          throw new Error("Institute already exists");
        db.institutes.push({ id: uid(), name: b.name.trim() });
      } else db.institutes = db.institutes.filter((i) => i.id !== id);
      return finish(null);
    }
    if (kind === "stats")
      return {
        institutes: db.institutes.length,
        students: 105 + db.users.filter((u) => u.role === "student").length,
        teachers: db.users.filter((u) => u.role === "teacher").length,
        requests_today: requests.filter(
          (r) => r.created_at?.slice(0, 10) === now().slice(0, 10),
        ).length,
        total_requests: 285 + requests.length,
        pending: requests.filter((r) => r.status === "pending").length,
      };
    if (kind === "analytics") {
      const firstDay = new Date(Date.now() - 29 * 86400000)
        .toISOString()
        .slice(0, 10);
      const daily = [
        "signup",
        "login",
        "certificate_added",
        "request_created",
      ].flatMap((kind) =>
        counts(
          db.events
            .filter((e) => e.kind === kind && e.at.slice(0, 10) >= firstDay)
            .map((e) => e.at.slice(0, 10)),
        ).map((p) => ({ ...p, kind })),
      );
      return {
        daily,
        monthly: counts(
          db.events
            .filter((e) => e.kind === "signup")
            .map((e) => e.at.slice(0, 7)),
        ),
        top: counts(
          db.users
            .filter((u) => u.role === "student")
            .map((u) => db.profiles[u.id].institute)
            .filter(Boolean),
        )
          .sort((a, b) => b.value - a.value)
          .slice(0, 10),
        breakdown: counts(requests.map((r) => r.status!)),
        active: new Set(
          db.events
            .filter((e) => Date.parse(e.at) > Date.now() - 604800000)
            .map((e) => e.user_id),
        ).size,
      };
    }
  }
  throw new Error("Unknown demo operation");
}
