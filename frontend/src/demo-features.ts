import { demoKey } from "./demo/seed";
import { studentImport } from "./demo/student-import";
import type {
  Store,
  Owned,
  DemoRuleSet,
  DemoRuleCategory,
  DemoClaim,
} from "./demo";
import type { User, Fields } from "./data";
export const unhandled = Symbol("legacy-operation");

function computeDemoPassport(
  ruleSet: DemoRuleSet | undefined,
  categories: DemoRuleCategory[],
  claims: DemoClaim[],
) {
  const enrichedCategories = categories.map((c) => {
    const mine = claims.filter((cl) => cl.category_id === c.id);
    const raw_verified_points = mine
      .filter((cl) => cl.status === "approved")
      .reduce((a, cl) => a + cl.points_awarded, 0);
    const verified_points = raw_verified_points;
    const pending_points = mine
      .filter((cl) => cl.status === "pending" && (!cl.intake_stage || cl.intake_stage==="review"))
      .reduce((a, cl) => a + cl.points_claimed, 0);
    return {
      ...c,
      verified_points,
      raw_verified_points,
      pending_points,
      claim_count: mine.length,
      remaining_cap: Math.max(0, c.cap - verified_points),
    };
  });
  const mins = ruleSet?.group_minimums || {};
  const groupNames = [
    ...new Set([
      ...Object.keys(mins),
      ...enrichedCategories.map((c) => c.group_name),
    ]),
  ];
  const groups = groupNames.map((name) => {
    const cats = enrichedCategories.filter((c) => c.group_name === name);
    const verified = cats.reduce((a, c) => a + c.verified_points, 0);
    const pending = cats.reduce((a, c) => a + c.pending_points, 0);
    const minimum = Number(mins[name] || 0);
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
  return {
    categories: enrichedCategories,
    groups,
    verified_total,
    pending_total,
    total_required,
    gap,
    eligible: !!ruleSet && gap === 0 && groups.every((g) => g.met),
  };
}
function rulesFor(db:Store,owner:string) {
  const p=db.profiles[owner];
  return db.rule_sets?.filter(r=>r.is_active && r.institution.toLowerCase()===p?.institute?.toLowerCase() && r.student_type===(p.student_type || "Regular") && [p.admission_batch,"All"].includes(r.admission_batch)).sort((a,b)=>Number(b.admission_batch!=="All")-Number(a.admission_batch!=="All"))[0];
}
function signature(db:Store,owner:string) {
  const p=db.profiles[owner], r=rulesFor(db,owner);
  return JSON.stringify([p.name,p.roll_number,p.department,p.institute,r?.id,r?.version || 1,(db.claims||[]).filter(c=>c.user_id===owner && c.status==="approved").map(c=>[c.id,c.title,c.organization,c.level,c.points_awarded,c.verifier,c.verified_at])]);
}
function reviewChecks(db:Store,c:DemoClaim) {
  const cat=db.rule_categories?.find(x=>x.id===c.category_id);
  const others=(db.claims||[]).filter(x=>x.user_id===c.user_id && x.status==="approved" && x.id!==c.id);
  const normalize=(s:string)=>s.trim().toLowerCase();
  const matches=others.filter(x=>normalize(x.title)===normalize(c.title) && normalize(x.organization)===normalize(c.organization) && x.start_date===c.start_date);
  const used=others.filter(x=>x.category_id===c.category_id && !matches.includes(x)).reduce((a,x)=>a+x.points_awarded,0);
  const points=Math.max(0,Math.min(c.points_claimed,(c.category_cap??cat?.cap??0)-used));
  const flags=[];
  if(c.file_hash && ((db.claims||[]).some(x=>x.id!==c.id && x.file_hash===c.file_hash) || db.certificates.some(x=>x.id!==c.certificate_id && x.file_hash===c.file_hash) || db.claim_files?.some(x=>x.claim_id!==c.id && x.file_hash===c.file_hash))) flags.push("This proof file appears on another record.");
  if(matches.length) flags.push("A level for this event was already verified.");
  if(points<c.points_claimed) flags.push("The category cap limits this award.");
  const short=c.hours<(c.minimum_hours??cat?.min_hours??0);
  const link=db.certificates.find(x=>x.id===c.certificate_id)?.link;
  const missing=!c.file_url && !link && !c.is_backfill;
  if(short) flags.push("Minimum hours have not been met.");
  if(missing) flags.push("Supporting proof is missing.");
  return {points,flags,matches,short,missing,link};
}
const uuid = () => crypto.randomUUID(),
  now = () => new Date().toISOString();
const eventTypes = [
  "Hackathon",
  "Competition",
  "Conference",
  "Workshop",
  "Sports",
  "Leave",
  "Other",
];
const roles = [
  {
    name: "Software engineer",
    skills: ["Programming", "Algorithms", "Git", "SQL"],
    certificates: ["CS50 Certificate"],
    courses: ["CS50x", "Git foundations", "Intro to SQL"],
  },
  {
    name: "Data analyst",
    skills: ["Python", "SQL", "Statistics"],
    certificates: ["Google Data Analytics Professional Certificate"],
    courses: ["Machine Learning Crash Course", "Intro to SQL", "Python basics"],
  },
  {
    name: "Frontend developer",
    skills: ["HTML", "CSS", "JavaScript"],
    certificates: ["Responsive Web Design Certification"],
    courses: [
      "Learn web development",
      "Responsive Web Design",
      "Accessibility fundamentals",
    ],
  },
];
export function eligibleTeachers(db: Store, owner: string) {
  const teachers = db.users.filter(
      (u) => u.role === "teacher" && u.is_active !== false,
    ),
    department = db.profiles[owner]?.department?.toLowerCase(),
    matched = teachers.filter(
      (t) =>
        department &&
        db.profiles[t.id]?.department?.toLowerCase() === department,
    );
  return matched;
}
export function notice(
  db: Store,
  id: string,
  title: string,
  body: string,
  link: string,
) {
  (db.notices ??= []).unshift({
    id: uuid(),
    user_id: id,
    title,
    body,
    link,
    created_at: now(),
    read_at: "",
  });
}
export function demoFeatures(
  db: Store,
  user: User,
  url: URL,
  method: string,
  b: Fields,
  save: () => void,
): unknown {
  const [, role, kind, id, action] = url.pathname.split("/"),
    q = url.searchParams,
    profile = db.profiles[user.id],
    needle = (q.get("q") || "").toLowerCase();
  function done(v: unknown = null) {
    save();
    return v;
  }
  function paged<T>(rows: T[]) {
    const list = rows.filter((r) =>
        JSON.stringify(r).toLowerCase().includes(needle),
      ),
      page = Number(q.get("page") || 1),
      limit = Math.min(100, Number(q.get("limit") || 20));
    return {
      rows: list.slice((page - 1) * limit, page * limit),
      total: list.length,
      page,
      limit,
    };
  }
  if (role === "notifications") {
    const notices = (db.notices || []).filter((n) => n.user_id === user.id);
    if (kind === "read") {
      notices.forEach((n) => (n.read_at = now()));
      return done();
    }
    return {
      ...paged(notices),
      unread: notices.filter((n) => !n.read_at).length,
    };
  }
  if (role !== user.role) return unhandled;
  if (kind === "points-gaps" && role === "teacher") {
    return db.users.filter(u=>u.role==="student" && eligibleTeachers(db,u.id).some(t=>t.id===user.id)).map(u=>({
      id:u.id, name:u.name, target:rulesFor(db,u.id)?.total_required || 0,
      verified:(db.claims || []).filter(c=>c.user_id===u.id && c.status==="approved").reduce((n,c)=>n+c.points_awarded,0),
    })).filter(s=>s.verified<s.target).sort((a,b)=>(b.target-b.verified)-(a.target-a.verified)||a.name.localeCompare(b.name)).slice(0,5);
  }
  if (kind === "attention" && role === "admin") {
    const students=db.users.filter(u=>u.role==="student" && u.is_active!==false);
    return {missing_department:students.filter(u=>!db.profiles[u.id]?.department?.trim()).length,
      missing_rules:students.filter(u=>!rulesFor(db,u.id)).length,
      old_claims:(db.claims || []).filter(c=>c.status==="pending" && (c.intake_stage || "review")==="review" && Date.parse(c.created_at)<Date.now()-7*86400000).length,
      failed_email:0, claims:db.claims?.length || 0, certificates:db.certificates.length};
  }

  if (kind === "roles") return paged(roles);
  if (kind === "balance") {
    const yr = new Date().getFullYear(),
      start = Date.parse(yr + "-01-01"),
      end = Date.parse(yr + "-12-31");
    const used = db.requests
        .filter((r) => r.user_id === user.id && r.status === "approved")
        .reduce(
          (a, r) =>
            a +
            Math.max(
              0,
              (Math.min(end, Date.parse(r.end_date!)) -
                Math.max(start, Date.parse(r.start_date!))) /
                86400000 +
                1,
            ),
          0,
        ),
      inst = db.institutes.find((i) => i.name === profile.institute);
    return {
      used,
      day_limit: inst?.day_limit ?? 10,
      event_types: inst?.event_types || eventTypes,
    };
  }
  if (kind === "portfolio") {
    if (method === "PUT") {
      if (b.visible === "true" && !/^[a-z0-9_-]{3,32}$/.test(b.username))
        throw Error(
          "Choose a username with 3–32 letters, numbers, hyphens or underscores",
        );
      profile.username = b.username;
      profile.visible = b.visible;
      return done();
    }
    return {
      username: profile.username,
      portfolio_public: profile.visible === "true",
    };
  }
  if (kind === "feed") {
    db.feed ??= [
      {
        id: "demo-course",
        title: "CS50x",
        type: "Course",
        topic: "Programming",
        source: "Harvard University",
        link: "https://cs50.harvard.edu/x/",
        deadline: "",
      },
      {
        id: "demo-contest",
        title: "Programming contests",
        type: "Contest",
        topic: "Programming",
        source: "Codeforces",
        link: "https://codeforces.com/contests",
        deadline: "",
      },
    ];
    if (id === "topics")
      return paged(
        [...new Set(db.feed.map((r) => r.topic).filter(Boolean))].map(
          (topic) => ({ topic }),
        ),
      );
    const pins = ((db.pins ??= {})[user.id] ??= []);
    if (method === "GET")
      return paged(
        db.feed
          .filter(
            (r) =>
              (!q.get("type") || r.type === q.get("type")) &&
              (!q.get("topic") || r.topic === q.get("topic")) &&
              (role === "admin" ||
                !r.deadline ||
                r.type === "Course" ||
                r.deadline >= now().slice(0, 10)),
          )
          .map((r) => ({ ...r, bookmarked: pins.includes(r.id) })),
      );
    if (role === "student" && action === "bookmark") {
      db.pins[user.id] =
        b.value === "true"
          ? [...new Set([...pins, id])]
          : pins.filter((k) => k !== id);
      return done();
    }
    if (role === "admin") {
      if (method === "DELETE") db.feed = db.feed.filter((r) => r.id !== id);
      else if (!/^https?:\/\//i.test(b.link))
        throw Error("Use an HTTP or HTTPS link");
      else if (id)
        Object.assign(
          db.feed.find((r) => r.id === id)!,
          b,
        );
      else db.feed.push({ ...b, id: uuid() });
      return done();
    }
  }
  if (kind === "certificates" && action === "visibility") {
    const c = db.certificates.find((r) => r.user_id === user.id && r.id === id);
    if (!c) throw Error("Certificate missing");
    c.is_public = b.value === "true";
    return done();
  }
  if (role === "student" && kind === "certificates" && method === "PUT" && id && !action) {
    const c = db.certificates.find((r) => r.user_id === user.id && r.id === id);
    if (!c) throw Error("Certificate missing");
    if (!b.name?.trim()) throw Error("Certificate name is required");
    c.name = b.name.trim();
    c.organization = b.organization ?? c.organization;
    c.credential_id = b.credential_id ?? c.credential_id;
    c.trust_level = "Self-declared";
    c.verifier = undefined;
    c.verified_at = undefined;
    for (const cl of (db.claims || []).filter((x) => x.certificate_id === c.id && x.status === "approved")) {
      if (cl.points_awarded > 0) {
        (db.points_ledger ??= []).unshift({
          id: uuid(),
          user_id: user.id,
          claim_id: cl.id,
          category_id: cl.category_id,
          points_delta: -cl.points_awarded,
          reason: "Certificate edited — returned to review",
          verifier_name: user.name,
          created_at: now(),
        });
      }
      cl.title = c.name;
      cl.organization = c.organization || "";
      cl.intake_stage=cl.status==="approved"?"review":cl.intake_stage==="planned"?"planned":"proof";
      cl.status = "pending";
      cl.trust_level = "Self-declared";
      cl.points_awarded = 0;
      cl.verifier = undefined;
      cl.verified_at = undefined;
    }
    return done(c);
  }
  if ((role==="student" || role==="teacher") && kind==="statements" && method==="POST") {
    const owner=role==="student"?user.id:b.student_id;
    if(role==="teacher" && !eligibleTeachers(db,owner).some(t=>t.id===user.id)) throw Error("Student unavailable");
    const rule=rulesFor(db,owner);
    if(!rule) throw Error("No matching rules");
    const code=uuid(), issued_at=now();
    (db.statements??={})[code]={user_id:owner,signature:signature(db,owner),issued_at,rule_version:rule.version||1};
    const passport = demoFeatures(db,db.users.find(u=>u.id===owner)!,new URL("/student/passport",url),"GET",{},()=>{});
    return done({code,issued_at,passport,profile:db.profiles[owner]});
  }
  if (role === "student" && kind === "passport") {
    const ruleSet = rulesFor(db,user.id);
    const categories = (db.rule_categories || []).filter(c=>c.rule_set_id===ruleSet?.id || db.claims?.some(cl=>cl.user_id===user.id && cl.status==="approved" && cl.category_id===c.id)).map(c=>({...c,historical:c.rule_set_id!==ruleSet?.id}));
    const claims = (db.claims || [])
      .filter((cl) => cl.user_id === user.id)
      .map((cl) => {
        const cat = categories.find((c) => c.id === cl.category_id);
        const lr = cl.leave_request_id ? db.requests.find((r) => r.id === cl.leave_request_id) : undefined;
        return {
          ...cl,
          category_name: cat?.name || "Activity",
          group_name: cat?.group_name || "General",
          leave_status: lr?.status,
        };
      });
    const ledger = (db.points_ledger || [])
      .filter((l) => l.user_id === user.id)
      .map((l) => ({
        ...l,
        category_name: categories.find((c) => c.id === l.category_id)?.name || "Activity",
        claim_title: (db.claims || []).find((c) => c.id === l.claim_id)?.title || "Claim",
      }));
    return {
      ruleSet,
      student: {
        admission_batch: profile.admission_batch || "2023",
        student_type: profile.student_type || "Regular",
        statement_code: profile.statement_code || "demo-statement-" + user.id,
      },
      claims,
      ledger,
      summary: computeDemoPassport(ruleSet, categories, claims),
    };
  }
  if (role === "student" && kind === "claims") {
    const ruleSet = rulesFor(db,user.id);
    const categories = (db.rule_categories || []).filter((c) => c.rule_set_id === ruleSet?.id);
    if(method==="POST" && id && (action==="proof" || action==="submit")) {
      const c=db.claims?.find(x=>x.id===id && x.user_id===user.id);
      if(!c) throw Error("Claim missing");
      if(action==="submit") {
        if(c.status!=="pending" || !["proof","review"].includes(c.intake_stage||"")) throw Error("Add proof before submitting.");
        if(c.intake_stage==="review")return done(c);
        c.intake_stage="review";
        for(const teacher of eligibleTeachers(db,user.id))notice(db,teacher.id,"Activity waiting for review",c.title,"/teacher/claims");
        db.events.push({kind:"submit_for_review",user_id:user.id,at:now()});
      } else {
        if(!b.file_url || c.status==="approved" || c.status==="pending" && (c.intake_stage||"review")==="review") throw Error("Choose a claim awaiting proof and a file.");
        const fields={file_url:b.file_url,file_name:b.file_name,file_type:b.file_type,file_hash:b.file_hash};
        Object.assign(c,fields,{intake_stage:"proof",status:"pending"});
        Object.assign(db.certificates.find(x=>x.id===c.certificate_id) || {},fields);
        (db.claim_files??=[]).push({claim_id:id,...fields});
      }
      return done(c);
    }
    if (method === "POST" && id === "import") {
      const cat = categories.find((c) => c.id === b.category_id);
      if (!cat || !ruleSet) throw Error("Rule category missing");
      const pts = Number(cat.points_by_level[b.level] || 0);
      if (!Object.hasOwn(cat.points_by_level, b.level)) throw Error("Invalid level");
      const certIds = (b.certificate_ids || "").split(",").map((s) => s.trim()).filter(Boolean);
      const created: DemoClaim[] = [];
      for (const certId of new Set(certIds)) {
        const cert = db.certificates.find((c) => c.id === certId && c.user_id === user.id);
        if (!cert) continue;
        if ((db.claims || []).some((cl) => cl.certificate_id === certId && cl.status !== "rejected")) continue;
        const cl: DemoClaim = {
          id: uuid(),
          user_id: user.id,
          rule_set_id: ruleSet.id,
          category_id: cat.id,
          title: cert.name || "Backfilled certificate",
          organization: cert.organization || "",
          level: b.level,
          start_date: cert.issue_date,
          end_date: cert.issue_date,
          hours: Math.max(0, Number(b.hours || 0) || 0),
          file_url: cert.file_url,
          file_name: cert.file_name,
          file_type: cert.file_type,
          file_hash: cert.file_hash,
          certificate_id: cert.id,
          status: "pending",
          trust_level: "Self-declared",
          points_claimed: pts,
          points_awarded: 0,
          flags: [],
          is_backfill: true,
          verify_code: uuid(),
          created_at: now(),
        };
        Object.assign(cl,{intake_stage:"proof",rule_version:ruleSet.version||1,category_cap:cat.cap,minimum_hours:cat.min_hours});
        (db.claim_files??=[]).push({claim_id:cl.id,certificate_id:cert.id,file_url:cert.file_url,file_hash:cert.file_hash});
        (db.claims ??= []).unshift(cl);
        created.push(cl);
      }
      return done({ count: created.length, claims: created });
    }
    if (method === "POST" && !id) {
      if (!b.title?.trim()) throw Error("Activity title is required");
      const cat = categories.find((c) => c.id === b.category_id);
      if (!cat || !ruleSet) throw Error("Rule category missing");
      if (!Object.hasOwn(cat.points_by_level, b.level)) throw Error("Select a valid achievement level");
      const hours = Math.max(0, Number(b.hours || 0) || 0);
      const pts = Number(cat.points_by_level[b.level] || 0);
      const requestLeave = b.request_leave === "true";
      if (requestLeave && (!b.start_date || !b.end_date || b.end_date < b.start_date))
        throw Error("Check your event dates for leave request");

      const flags: string[] = [];
      if (cat.min_hours > 0 && hours < cat.min_hours)
        flags.push(`Below ${cat.min_hours}h minimum (${hours}h logged)`);
      if (
        b.file_hash &&
        (db.certificates.some((c) => c.file_hash === b.file_hash) ||
          (db.claims || []).some((cl) => cl.file_hash === b.file_hash && cl.status !== "rejected"))
      )
        flags.push("Duplicate file hash detected");
      if (b.is_backfill === "true" && !b.file_url && !b.link?.trim())
        throw new Error("Attach proof or enter a verification link for this past activity.");
      const usedPts = (db.claims || [])
        .filter((cl) => cl.user_id === user.id && cl.category_id === cat.id && cl.status === "approved")
        .reduce((a, cl) => a + cl.points_awarded, 0);
      if (usedPts >= cat.cap) flags.push("Category cap already reached");

      const certId = uuid();
      db.certificates.unshift({
        id: certId,
        user_id: user.id,
        name: b.title.trim(),
        organization: b.organization || "",
        link: b.link || "",
        issue_date: b.end_date || b.start_date || now().slice(0, 10),
        credential_id: b.credential_id || "",
        tags: [cat.group_name.toLowerCase(), b.level.toLowerCase()],
        file_url: b.file_url,
        file_name: b.file_name,
        file_type: b.file_type,
        file_hash: b.file_hash,
        trust_level: "Self-declared",
        verify_code: uuid(),
        is_public: false,
        created_at: now(),
      });
      db.events.push({ kind: "certificate_added", user_id: user.id, at: now() });

      let leaveId: string | undefined;
      if (requestLeave) {
        leaveId = uuid();
        db.requests.unshift({
          id: leaveId,
          user_id: user.id,
          event_name: b.title.trim(),
          type: b.leave_type || "Other",
          start_date: b.start_date,
          end_date: b.end_date,
          notes: b.notes || `${cat.name} (${b.level})`,
          file_url: b.file_url,
          file_name: b.file_name,
          file_type: b.file_type,
          status: "pending",
          created_at: now(),
        });
        db.events.push({ kind: "request_created", user_id: user.id, at: now() });
        for (const t of eligibleTeachers(db, user.id))
          notice(db, t.id, "New request", b.title.trim(), "/teacher/pending");
      }

      const cl: DemoClaim = {
        id: uuid(),
        user_id: user.id,
        rule_set_id: ruleSet.id,
        category_id: cat.id,
        title: b.title.trim(),
        organization: b.organization || "",
        level: b.level,
        start_date: b.start_date,
        end_date: b.end_date,
        hours,
        file_url: b.file_url,
        file_name: b.file_name,
        file_type: b.file_type,
        file_hash: b.file_hash,
        certificate_id: certId,
        leave_request_id: leaveId,
        status: "pending",
        trust_level: "Self-declared",
        points_claimed: pts,
        points_awarded: 0,
        flags,
        is_backfill: b.is_backfill === "true",
        verify_code: uuid(),
        created_at: now(),
      };
      Object.assign(cl,{intake_stage:b.file_url||b.link?"proof":"planned",rule_version:ruleSet.version||1,category_cap:cat.cap,minimum_hours:cat.min_hours});
      if(b.file_url||b.link)(db.claim_files??=[]).push({claim_id:cl.id,certificate_id:certId,file_url:b.file_url,file_hash:b.file_hash});
      (db.claims ??= []).unshift(cl);
      db.events.push({kind:"create_activity",user_id:user.id,at:now()});
      return done(cl);
    }
    if (method === "PUT" && id) {
      const cl = (db.claims || []).find((c) => c.id === id && c.user_id === user.id);
      if (!cl) throw Error("Claim missing");
      if (cl.status === "approved" && cl.points_awarded > 0) {
        (db.points_ledger ??= []).unshift({
          id: uuid(),
          user_id: user.id,
          claim_id: cl.id,
          category_id: cl.category_id,
          points_delta: -cl.points_awarded,
          reason: "Edited verified claim — returned to review",
          verifier_name: user.name,
          created_at: now(),
        });
      }
      cl.title = b.title?.trim() || cl.title;
      cl.organization = b.organization ?? cl.organization;
      cl.hours = Math.max(0, Number(b.hours ?? cl.hours) || 0);
      cl.intake_stage=cl.status==="approved"?"review":cl.intake_stage==="planned"?"planned":"proof";
      cl.status = "pending";
      cl.trust_level = "Self-declared";
      cl.points_awarded = 0;
      cl.verifier = undefined;
      cl.verified_at = undefined;
      if (cl.certificate_id) {
        const cert = db.certificates.find((x) => x.id === cl.certificate_id);
        if (cert) {
          cert.name = cl.title;
          cert.organization = cl.organization;
          cert.trust_level = "Self-declared";
          cert.verifier = undefined;
          cert.verified_at = undefined;
        }
      }
      return done(cl);
    }
  }
  if (
    (kind === "certificates" || kind === "institutes") &&
    (method === "DELETE" || action === "restore")
  ) {
    const deleted = (db.deleted ??= []),
      type = kind === "institutes" ? "institute" : "certificate",
      rows = kind === "institutes" ? db.institutes : db.certificates;
    if (method === "DELETE") {
      const index = rows.findIndex(
        (r) =>
          r.id === id && (role === "admin" || (r as Owned).user_id === user.id),
      );
      if (index < 0) throw Error("Record missing");
      deleted.unshift({ kind: type, row: rows.splice(index, 1)[0] });
    } else {
      const idx = deleted.findIndex(
        (d) =>
          d.kind === type &&
          d.row.id === id &&
          (role === "admin" || (d.row as Owned).user_id === user.id),
      );
      if (idx < 0) throw Error("Deleted record missing");
      rows.push(deleted.splice(idx, 1)[0].row as Owned);
    }
    return done();
  }
  if (role === "admin") {
    if (kind === "deleted")
      return paged((db.deleted || []).map((d) => ({ ...d.row, kind: d.kind })));
    if (kind === "audit")
      return paged(
        [...db.events]
          .reverse()
          .filter(
            (e) =>
              (!q.get("action") || e.kind.includes(q.get("action")!)) &&
              (!q.get("date") || e.at.startsWith(q.get("date")!)),
          )
          .map((e, i) => ({
            id: i,
            action: e.kind,
            entity: "demo",
            actor: db.profiles[e.user_id]?.name,
            created_at: e.at,
          }))
          .filter((e) => !q.get("actor") || e.actor?.includes(q.get("actor")!)),
      );
    if (kind === "users" && id) {
      const u = db.users.find((u) => u.id === id);
      if (!u) throw Error("User missing");
      if (b.action === "reset")
        throw Error("Password reset email requires the live API.");
      if(b.action==="department"){
        if(u.role==="admin" || !b.value?.trim() || (u.is_hod && db.profiles[id].department.toLowerCase()!==b.value.trim().toLowerCase()))throw Error("Choose a department and remove any current HOD assignment first.");
        db.profiles[id].department=b.value.trim();
      }
      if(b.action==="cohort") {
        if(u.role!=="student" || !b.admission_batch?.trim() || !["Regular","Lateral Entry"].includes(b.student_type))throw Error("Choose a student and a valid cohort.");
        Object.assign(db.profiles[id],{admission_batch:b.admission_batch.trim(),student_type:b.student_type});
      }
      if (b.action === "hod") u.is_hod = b.value === "true";
      if (b.action === "institute") db.profiles[id].institute = b.value;
      if (b.action === "deactivate" || b.action === "reactivate")
        u.is_active = b.action === "reactivate";
      return done();
    }
    if (kind === "institutes" && method === "PUT") {
      const r = db.institutes.find((r) => r.id === id);
      if (!r) throw Error("Institute missing");
      r.day_limit = Number(b.day_limit);
      r.event_types = b.event_types.split(",").map((t) => t.trim());
      return done();
    }
    if (kind === "rules") {
      if (method === "GET") {
        return (db.rule_sets || []).map((rs) => ({
          ...rs,
          categories: (db.rule_categories || []).filter((c) => c.rule_set_id === rs.id),
        }));
      }
      if(method==="POST" && id==="publish"){
        const spec=JSON.parse(b.definition) as DemoRuleSet & {categories:DemoRuleCategory[]};
        const old=db.rule_sets?.find(r=>r.id===spec.id);
        if((old?(old.version||1):0)!==spec.version)throw Error("Rules changed. Reload the preview.");
        if(!spec.name?.trim()||!spec.institution?.trim()||!spec.admission_batch?.trim()||!["Regular","Lateral Entry"].includes(spec.student_type)||!Number.isInteger(spec.total_required)||spec.total_required<1||!spec.categories.length)throw Error("Complete the rule set.");
        if(db.rule_sets?.some(r=>r.id!==spec.id && r.institution.toLowerCase()===spec.institution.toLowerCase() && r.student_type===spec.student_type && r.admission_batch===spec.admission_batch))throw Error("This cohort already has rules.");
        const oldCats=(db.rule_categories||[]).filter(c=>c.rule_set_id===spec.id);
        if(oldCats.some(c=>!spec.categories.some(n=>n.id===c.id)))throw Error("Keep existing categories.");
        const valid=(n:number)=>Number.isInteger(n)&&n>=0&&n<=10000;
        for(const c of spec.categories)if(!c.name || !c.group_name || !c.required_evidence || !valid(c.cap)||!valid(c.min_hours)||!Object.keys(c.points_by_level).length||!Object.values(c.points_by_level).every(valid)||(c.id&&!oldCats.some(n=>n.id===c.id)))throw Error("Invalid category.");
        if(!Object.values(spec.group_minimums).every(valid))throw Error("Invalid group minimum.");
        const {categories,...fields}=spec;
        const next={...fields,id:spec.id||uuid(),version:(spec.version||0)+1,is_active:true};
        if(old)(db.rule_versions??=[]).push({...old,categories:oldCats});
        db.rule_sets=[...(db.rule_sets||[]).filter(r=>r.id!==next.id),next];
        db.rule_categories=[...(db.rule_categories||[]).filter(c=>c.rule_set_id!==next.id),...categories.map(c=>({...c,id:c.id||uuid(),rule_set_id:next.id}))];
        db.events.push({kind:"publish_rules",user_id:user.id,at:now()});
        return done(next);
      }
    }
    if(kind==="export" && id==="accreditation" && method==="GET") {
      const groups=new Map<string,{admission_batch:string;department:string;group_name:string;category:string;verified_claims:number;total_points:number}>();
      for(const claim of db.claims||[]) {
        if(claim.status!=="approved")continue;
        const cat=db.rule_categories?.find(c=>c.id===claim.category_id),profile=db.profiles[claim.user_id];
        if(!cat || !profile)continue;
        const values=[profile.admission_batch||"",profile.department||"",cat.group_name,cat.name];
        const key=JSON.stringify(values),row=groups.get(key)||{admission_batch:values[0],department:values[1],group_name:values[2],category:values[3],verified_claims:0,total_points:0};
        row.verified_claims++;row.total_points+=claim.points_awarded;
        groups.set(key,row);
      }
      return [...groups.values()];
    }
    if (kind === "import" && method === "POST") {
      const result = studentImport(db, b.csv || "", id, q, user.id);
      return id === "confirm" ? done(result) : result;
    }
    if (kind === "export")
      throw Error("Connect to the live API to import or export records.");
  }
  if (kind === "resume.pdf")
    throw Error("Connect to the live API to download a typeset PDF.");
  if (role === "student" && kind === "requests" && action === "withdraw") {
    const r = db.requests.find(
      (r) => r.id === id && r.user_id === user.id && r.status === "pending",
    );
    if (!r) throw Error("Pending request missing");
    r.status = "withdrawn";
    for (const t of eligibleTeachers(db, user.id))
      notice(db, t.id, "Request withdrawn", r.event_name!, "/teacher");
    return done();
  }
  if (role === "teacher") {
    const visible = (r: { user_id: string }) =>
      eligibleTeachers(db, r.user_id).some((u) => u.id === user.id);
    if (kind === "claims") {
      if (method === "GET") {
        const status = q.get("status") || "pending";
        return (db.claims || [])
          .filter((cl) => cl.status === status && visible(cl) && (status!=="pending" || (cl.intake_stage||"review")==="review")).sort((a,b)=>a.created_at.localeCompare(b.created_at))
          .map((cl) => {
            const cat = (db.rule_categories || []).find((c) => c.id === cl.category_id);
            const lr = cl.leave_request_id
              ? db.requests.find((r) => r.id === cl.leave_request_id)
              : undefined;
            return {
              ...cl,
              flags:reviewChecks(db,cl).flags,evidence_link:reviewChecks(db,cl).link,required_evidence:cat?.required_evidence, effective_hours:cl.minimum_hours??cat?.min_hours,
              student: db.profiles[cl.user_id]?.name,
              usn: db.profiles[cl.user_id]?.roll_number,
              category_name: cat?.name || "Activity",
              group_name: cat?.group_name || "General",
              category_cap: cat?.cap ?? 30,
              leave_status: lr?.status,
            };
          });
      }
      if(method==="POST" && id==="bulk" && action==="verify") {
        const ids=[...new Set((b.ids||"").split(","))];
        if(!ids.length || ids.length>50)throw Error("Select up to 50 claims.");
        for(const claimId of ids){
          const c=db.claims?.find(x=>x.id===claimId && visible(x));
          if(!c || reviewChecks(db,c).flags.length)throw Error("Warnings need individual review.");
          demoFeatures(db,user,new URL("/teacher/claims/"+claimId+"/approve",url),method,{},()=>{});
        }
        return done();
      }
      if (method === "POST" && id && action) {
        const cl = (db.claims || []).find((c) => c.id === id && visible(c));
        if (!cl) throw Error("Claim missing");
        if ((action === "reject" || action === "revoke") && !b.remark?.trim())
          throw Error(`A ${action} reason is required`);
        if (action === "revoke") {
          if (cl.status !== "approved") throw Error("Only approved claims can be revoked");
          if (cl.points_awarded > 0) {
            (db.points_ledger ??= []).unshift({
              id: uuid(),
              user_id: cl.user_id,
              claim_id: cl.id,
              category_id: cl.category_id,
              points_delta: -cl.points_awarded,
              reason: `Revoked: ${b.remark}`,
              verifier_name: user.name,
              created_at: now(),
            });
          }
          cl.status = "revoked";
          cl.trust_level = "Self-declared";
          cl.points_awarded = 0;
          cl.revoked_at = now();
          cl.revoke_reason = b.remark;
          if (cl.certificate_id) {
            const cert = db.certificates.find((x) => x.id === cl.certificate_id);
            if (cert) {
              cert.trust_level = "Self-declared";
              cert.revoked_at = now();
              cert.revoke_reason = b.remark;
            }
          }
          db.events.push({kind:"revoke_claim",user_id:user.id,at:now()});
          notice(db, cl.user_id, "Verification revoked", `${cl.title} — ${b.remark}`, "/student/passport");
          return done(cl);
        }
        if (cl.status !== "pending" || (cl.intake_stage||"review")!=="review") throw Error("Claim is no longer pending");
        if (action === "approve") {
          const {points:awarded,matches,short,missing}=reviewChecks(db,cl);
          if(short||missing) throw Error("Send back for the required evidence or hours.");
          if(matches.some(x=>x.points_claimed>=cl.points_claimed))throw Error("Same or higher level already verified.");
          for(const previous of matches)demoFeatures(db,user,new URL("/teacher/claims/"+previous.id+"/revoke",url),"POST",{remark:"Replaced by a higher level for the same event."},()=>{});
          cl.revoked_at=undefined; cl.revoke_reason=undefined;
          cl.status = "approved";
          cl.trust_level = "Faculty-verified";
          cl.points_awarded = awarded;
          cl.remark = b.remark || "";
          cl.verified_by = user.id;
          cl.verifier = user.name;
          cl.verified_at = now();
          if (awarded > 0) {
            (db.points_ledger ??= []).unshift({
              id: uuid(),
              user_id: cl.user_id,
              claim_id: cl.id,
              category_id: cl.category_id,
              points_delta: awarded,
              reason: `Approved: ${cl.title}`,
              verifier_name: user.name,
              created_at: now(),
            });
          }
          if (cl.certificate_id) {
            const cert = db.certificates.find((x) => x.id === cl.certificate_id);
            if (cert) {
              cert.trust_level = "Faculty-verified";
              cert.verifier = user.name;
              cert.verified_at = now();
              cert.revoked_at = undefined;
              cert.revoke_reason = undefined;
            }
          }
          db.events.push({kind:"approve_claim",user_id:user.id,at:now()});
          notice(db, cl.user_id, "Activity claim verified", `${cl.title} (+${awarded} pts)`, "/student/passport");
          return done(cl);
        }
        if (action === "reject") {
          cl.status = "rejected";
          cl.remark = b.remark;
          cl.verifier = user.name;
          cl.verified_at = now();
          db.events.push({kind:"reject_claim",user_id:user.id,at:now()});
          notice(db, cl.user_id, "Activity claim rejected", `${cl.title} — ${b.remark}`, "/student/passport");
          return done(cl);
        }
      }
    }
    if (kind === "students" && id) {
      if (!eligibleTeachers(db, id).some((t) => t.id === user.id))
        throw Error("Student unavailable");
      const ruleSet = rulesFor(db,id);
      const categories = (db.rule_categories || []).filter((c) => c.rule_set_id === ruleSet?.id);
      const stClaims = (db.claims || []).filter((c) => c.user_id === id);
      return {
        profile: db.profiles[id],
        certificates: paged(db.certificates.filter((r) => r.user_id === id)),
        requests: paged(db.requests.filter((r) => r.user_id === id)),
        passport: computeDemoPassport(ruleSet, categories, stClaims),
      };
    }
    if (kind === "calendar") {
      const month = q.get("month") || now().slice(0, 7),
        rows = [];
      for (let i = 1; i <= 31; i++) {
        const day = month + "-" + String(i).padStart(2, "0"),
          hits = db.requests.filter(
            (r) =>
              visible(r) &&
              r.status === "approved" &&
              r.start_date! <= day &&
              r.end_date! >= day,
          );
        if (hits.length)
          rows.push({
            day,
            count: hits.length,
            names: hits.map((r) => db.profiles[r.user_id].name).join(", "),
          });
      }
      return paged(rows);
    }
    if (method === "POST" && (kind === "requests" || kind === "bulk")) {
      const ids = kind === "bulk" ? b.ids.split(",") : [id],
        decision = kind === "bulk" ? id : action,
        override = b.override === "true";
      if (decision === "reject" && !b.remark?.trim())
        throw Error("A rejection reason is required");
      const selected = ids.map((id) => db.requests.find((r) => r.id === id));
      for (const r of selected) {
        if (
          !r ||
          !visible(r) ||
          (!override && r.status !== "pending") ||
          (override &&
            (!user.is_hod ||
              r.overridden_at ||
              r.status === "pending" ||
              r.status === "withdrawn" ||
              r.approver === user.name ||
              db.profiles[r.user_id].department !== profile.department))
        )
          throw Error("Request unavailable");
      }
      for (const r of selected as Owned[]) {
        r.status = decision === "approve" ? "approved" : "rejected";
        r.remark = b.remark;
        r.approver = user.name;
        r.decided_at = now();
        if (override) r.overridden_at = now();
        notice(
          db,
          r.user_id,
          "Request " + r.status,
          r.event_name + " · " + (b.remark || ""),
          "/student?tab=Leave%20%2F%20event%20requests",
        );
        db.events.push({
          kind: "request_" + r.status,
          user_id: user.id,
          at: now(),
        });
      }
      return done();
    }
  }
  return unhandled;
}
export function demoPublic(path: string) {
  const db = JSON.parse(
    localStorage.getItem(demoKey) || "null",
  ) as Store | null;
  if (!db) throw Error("Public record unavailable offline");
  const url = new URL(path, "https://demo.local"),
    [, , kind, key] = url.pathname.split("/");
  if (kind === "verify") {
    const c = db.certificates.find((c) => c.verify_code === key && c.is_public);
    if (c)
      return {
        kind: "certificate",
        name: c.name,
        holder: db.profiles[c.user_id].name,
        issue_date: c.issue_date,
        organization: c.organization,
        trust_level: c.trust_level || "Self-declared",
        verifier: c.verifier,
        verified_at: c.verified_at,
        revoked_at: c.revoked_at,
      };
    const cl = (db.claims || []).find((x) => x.verify_code === key);
    if (cl && db.certificates.some(c=>c.id===cl.certificate_id && c.is_public)) {
      const cat = (db.rule_categories || []).find((x) => x.id === cl.category_id);
      return {
        kind: "claim",
        name: cl.title,
        holder: db.profiles[cl.user_id]?.name,
        issue_date: cl.end_date || cl.start_date,
        organization: cl.organization,
        trust_level: cl.trust_level,
        verifier: cl.verifier,
        verified_at: cl.verified_at,
        revoked_at: cl.revoked_at,
        points_awarded: cl.points_awarded,
        level: cl.level,
        category_name: cat?.name,
      };
    }
    const issued=db.statements?.[key];
    if(issued) return {kind:"statement",current:issued.signature===signature(db,issued.user_id),issued_at:issued.issued_at,rule_version:issued.rule_version};
    if(Object.values(db.profiles).some(p=>p.statement_code===key))return {kind:"statement",current:false,legacy:true};

  } else {
    const owner = Object.entries(db.profiles).find(
      ([, p]) => p.username === key && p.visible === "true",
    );
    if (owner) {
      const [id, p] = owner,
        rows = db.certificates
          .filter((c) => c.user_id === id && c.is_public)
          .filter((c) =>
            (c.name || "")
              .toLowerCase()
              .includes((url.searchParams.get("q") || "").toLowerCase()),
          )
          .map((c) => ({
            name: c.name,
            organization: c.organization,
            issue_date: c.issue_date,
            verify_code: c.verify_code,
            trust_level: c.trust_level || "Self-declared",
            revoked_at: c.revoked_at,
            verifier: !c.revoked_at && c.trust_level==="Faculty-verified" ? c.verifier : undefined,
          }));
      const verified = (db.claims || []).filter((x) => x.user_id === id && x.status === "approved");
      const page = Number(url.searchParams.get("page") || 1);
      return {
        profile: {
          name: p.name,
          bio: p.bio,
          skills: p.skills,
          github: p.github,
          linkedin: p.linkedin,
          institute: p.institute,
          usn: p.roll_number,
          statement_code: Object.entries(db.statements||{}).filter(([,s])=>s.user_id===id).sort((a,b)=>b[1].issued_at.localeCompare(a[1].issued_at))[0]?.[0],
          verified_count: verified.length,
          verified_total: verified.reduce((a, x) => a + x.points_awarded, 0),
        },
        certificates: {
          rows: rows.slice((page - 1) * 20, page * 20),
          total: rows.length,
          limit: 20,
          page,
        },
      };
    }
  }
  throw Error("Public record unavailable offline");
}
