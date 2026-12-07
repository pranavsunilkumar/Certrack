import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  Award,
  Clock,
  UserRound,
  FileText,
  Flame,
  Download,
  Compass,
} from "lucide-react";
import {
  api,
  errorText,
  type RecordItem,
  type User,
  type Analytics,
  type Fields,
} from "./data";
import { Panel, RequestCard, useChange, Button, label } from "./ui";
import { download } from "./convenience";
import { toast } from "sonner";
import {
  ClaimModal,
  claimStatus, type ClaimRecord,
  downloadPassportStatement,
  type PassportData,
} from "./passport";

type Balance = { used: number; day_limit: number; event_types?: string[] };

export function Ring({
  value,
  max,
  caption,
}: {
  value: number;
  max: number;
  caption?: string;
}) {
  const radius = 23;
  return (
    <span className="progress-ring">
      <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
        <circle
          cx="28"
          cy="28"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeOpacity=".16"
          strokeWidth="3"
        />
        <circle
          cx="28"
          cy="28"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          pathLength="100"
          strokeDasharray={
            Math.max(0, Math.min(100, (100 * value) / Math.max(max, 1))) +
            " 100"
          }
          transform="rotate(-90 28 28)"
        />
      </svg>
      {caption && <small>{caption}</small>}
    </span>
  );
}

export function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export function dayDiff(date?: string) {
  return date
    ? Math.round(
        (Date.parse(date.slice(0, 10)) -
          Date.parse(new Date().toISOString().slice(0, 10))) /
          86400000,
      )
    : NaN;
}

function Metric({
  title,
  value,
  sub,
  icon,
}: {
  title: string;
  value: number | string;
  sub?: string;
  icon: ReactNode;
}) {
  return (
    <Panel>
      {icon}
      <small>{title}</small>
      <strong className="metric">{value}</strong>
      {sub && <small className="muted">{sub}</small>}
    </Panel>
  );
}

type Summary = {
  requests: RecordItem[];
  certs?: RecordItem[];
  balance?: Balance;
  passport?: PassportData;
  profile?: Fields;
  portfolio?: { username: string; portfolio_public: boolean };
  feed?: Fields[];
  approved?: RecordItem[];
  students?: number;
  rejected?: number;
  claims?: ClaimRecord[];
  recent?: RecordItem[];
  gaps?: {id:string;name:string;target:number;verified:number}[];
  attention?: Record<string,number>;
  stats?: Record<string, number>;
  analytics?: Analytics;
};

async function summary(user: User): Promise<Summary> {
  if (user.role === "student") {
    const [requests, certs, balance, passport, profile, portfolio, feedPage] =
      await Promise.all([
        api<RecordItem[]>("/student/requests"),
        api<RecordItem[]>("/student/certificates"),
        api<Balance>("/student/balance"),
        api<PassportData>("/student/passport"),
        api<Fields>("/student/profile"),
        api<{ username: string; portfolio_public: boolean }>("/student/portfolio"),
        api<{ rows: Fields[] }>("/student/feed?limit=4"),
      ]);
    return {
      requests,
      certs,
      balance,
      passport,
      profile,
      portfolio,
      feed: feedPage.rows,
    };
  }
  if (user.role === "teacher") {
    const [requests, approved, rejected, students, claims, gaps, verified, returned] = await Promise.all([
      api<RecordItem[]>("/teacher/requests?status=pending"),
      api<RecordItem[]>("/teacher/requests?status=approved"),
      api<RecordItem[]>("/teacher/requests?status=rejected"),
      api<RecordItem[]>("/teacher/students"),
      api<ClaimRecord[]>("/teacher/claims?status=pending"),
      api<Summary["gaps"]>("/teacher/points-gaps"),
      api<ClaimRecord[]>("/teacher/claims?status=approved"),
      api<ClaimRecord[]>("/teacher/claims?status=rejected"),
    ]);
    return {
      requests,
      approved,
      rejected: rejected.length,
      students: students.length,
      claims,gaps,recent:[...approved,...rejected,...[...verified,...returned].map(c=>({id:c.id,event_name:c.title,student:c.student,status:c.status,decided_at:c.verified_at || c.created_at}))].sort((a,b)=>(b.decided_at||"").localeCompare(a.decided_at||"")).slice(0,5),
    };
  }
  const [stats, analytics, page, attention] = await Promise.all([
    api<Record<string, number>>("/admin/stats"),
    api<Analytics>("/admin/analytics"),
    api<{ rows: RecordItem[] }>("/admin/requests?page=1&limit=5"),
    api<Record<string,number>>("/admin/attention"),
  ]);
  return { requests: page.rows, stats, analytics, attention };
}

export function Overview({ user }: { user: User }) {
  const { version } = useChange(),
    [data, set] = useState<Summary>(),
    [error, err] = useState(""),
    [retry, again] = useState(0),
    [claimOpen, setClaimOpen] = useState(false);

  useEffect(() => {
    let live = true;
    err("");
    summary(user)
      .then((v) => {
        if (live) set(v);
      })
      .catch((e) => {
        if (live) err(errorText(e));
      });
    return () => {
      live = false;
    };
  }, [user.id, user.role, version, retry]);

  if (error)
    return (
      <Panel>
        <p role="alert">{error}</p>
        <Button onClick={() => again((n) => n + 1)}>Retry</Button>
      </Panel>
    );
  if (!data)
    return (
      <div className="skeleton" aria-label="Loading overview" role="status" />
    );

  const {
    requests,
    certs = [],
    balance,
    passport,
    profile = {},
    portfolio,
    feed = [],
    approved = [],
    stats,
    analytics,
  } = data;

  const now = new Date(),
    hour = now.getHours(),
    greeting = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
  const expiring = certs.filter(
      (r) => dayDiff(r.expiry_date) >= 0 && dayDiff(r.expiry_date) <= 30,
    ),
    declined = requests.filter((r) => r.status === "rejected" && r.remark);

  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const week = approved.filter(
    (r) =>
      r.start_date! <= sunday.toISOString().slice(0, 10) &&
      r.end_date! >= monday.toISOString().slice(0, 10),
  );

  // Activity streak
  const activeDates = new Set(
    [
      ...certs.map((c) => c.created_at?.slice(0, 10)),
      ...requests.map((r) => r.created_at?.slice(0, 10)),
    ].filter(Boolean),
  );
  let streak = 0;
  for (let i = 0; i < 365; i++) {
    const check = new Date(now);
    check.setDate(check.getDate() - i);
    if (activeDates.has(check.toISOString().slice(0, 10))) streak++;
    else if (i > 0) break;
  }

  const queue = [
    ...requests.map(r=>({id:r.id,name:r.event_name,student:r.student,date:r.created_at,path:"/teacher/pending#request-"+r.id,kind:"Leave"})),
    ...(data.claims || []).map(c=>({id:c.id,name:c.title,student:c.student,date:c.created_at,path:"/teacher/claims#claim-"+c.id,kind:"Activity"})),
  ].sort((a,b)=>(a.date || "").localeCompare(b.date || ""));
  const attention=data.attention;
  if (stats && analytics && attention) return <div className="stack">
    <Panel><h2>Needs attention</h2><ul className="home-list">
      {Object.entries({failed_email:"Failed emails",missing_department:"Students without a department",missing_rules:"Students without matching rules",old_claims:"Claims waiting over 7 days"}).map(([key,name])=><li key={key}><span>{name}</span><strong>{attention[key]}</strong></li>)}
    </ul></Panel>
    <div className="overview-metrics">{Object.entries({students:stats.students,staff:stats.teachers,claims:attention.claims,certificates:attention.certificates}).map(([k,v])=><Metric key={k} title={label(k)} value={v} icon={<FileText/>}/>)}</div>
    <div className="row"><Link className="button primary-action" to="/admin/users?import=1">Import students</Link><Link className="button" to="/admin/rules">Edit rules</Link><Button onClick={()=>void download("/admin/export/accreditation/csv","certrack-accreditation.csv").catch(e=>toast.error(errorText(e)))}>Export report</Button></div>
    <Panel><h2>Requests per day</h2><Sparkline points={analytics.daily.filter(p=>p.kind==="request_created").map(p=>p.value)}/><Link to="/admin/analytics">View all trends</Link></Panel>
    <details><summary>Request and institution totals</summary><div className="overview-metrics">{Object.entries(stats).map(([k,v])=><Metric key={k} title={label(k)} value={v} icon={<FileText/>}/>)}</div></details>
    <h2>Latest requests</h2>{requests.length?requests.map(r=><RequestCard key={r.id} r={r}/>):<p>No requests yet. <Link to="/admin/requests">Open request history</Link></p>}
  </div>;
  if (user.role==="teacher") return <div className="stack">
    <Panel><h2>Waiting for review ({queue.length})</h2>{queue.length?<><p>Oldest first. Choose a record to review its details.</p><ul className="home-list">{queue.slice(0,5).map(q=><li key={q.id}><Link to={q.path}>{q.name}</Link><small>{q.student} · {q.kind} · {q.date?.slice(0,10)}</small></li>)}</ul><Link className="button primary-action" to={queue[0].path}>Start reviewing</Link></>:<p>You have reviewed everything in your department. <Link to="/teacher/approved">View decisions</Link></p>}</Panel>
    <Panel><h2>Students furthest from their points target</h2>{data.gaps?.length?<ul className="home-list">{data.gaps.map(g=><li key={g.id}>{g.name}<span>{g.verified} / {g.target} · {g.target-g.verified} remaining</span></li>)}</ul>:<p>No gaps among students with assigned rules.</p>}<Link to="/teacher/students">Open student records ({data.students})</Link></Panel>
    <Panel><h2>On leave this week</h2>{week.length?week.map(r=><p key={r.id}>{r.student} · {r.start_date} – {r.end_date}</p>):<p>No approved leave this week.</p>}<Link to="/teacher/calendar">View calendar</Link></Panel>
    <Panel><h2>Recent decisions</h2>{data.recent?.length?data.recent.map(r=><p key={r.id}>{r.event_name} · {r.student} · {r.status==="approved"?"Approved":"Sent back"}</p>):<p>Your decisions will appear here after your first review.</p>}<Link to="/teacher/claims">Open activity reviews</Link> · <Link to="/teacher/approved">Leave decisions</Link></Panel>
  </div>;
  if (!balance || !passport) return null;
  const actions=[
    ...passport.claims.filter(c=>c.status==="rejected" || c.status==="pending" && ["planned","proof"].includes(c.intake_stage || "")).map(c=>({id:c.id,title:c.title,why:c.status==="rejected"?c.remark || "Your mentor requested a change.":c.intake_stage==="proof"?"Your proof is ready to submit.":"Attach evidence after the event.",action:c.intake_stage==="proof"?"Review and send":c.status==="rejected"?"Update claim":"Add proof",to:"/student/passport#claim-"+c.id})),
    ...expiring.map(c=>({id:c.id,title:c.name,why:"Expires in "+dayDiff(c.expiry_date)+" days",action:"View certificate",to:"/student/certificates?q="+encodeURIComponent(c.name||"")})),
    ...declined.map(r=>({id:r.id,title:r.event_name,why:r.remark,action:"View leave decision",to:"/student/requests"})),
  ];
  const keys="name date_of_birth gender phone address city state institute department roll_number degree branch college graduation_year cgpa linkedin github skills bio".split(" ");
  const pct=Math.round(100*keys.filter(k=>profile[k]?.trim()).length/keys.length);
  return <div className="stack">
    <Panel><small>{passport.ruleSet?.name || "Activity Passport"}</small><h2 className="home-total">{passport.ruleSet?passport.summary.verified_total+" / "+passport.summary.total_required+" activity points":"Activity rules needed"}</h2>
      {passport.ruleSet?<><p>{passport.summary.verified_total} approved · {passport.summary.pending_total} waiting for mentor · {passport.summary.gap} remaining</p><progress aria-label="Approved activity points" value={passport.summary.verified_total} max={passport.summary.total_required}/><ul className="home-list">{passport.summary.groups.map(g=><li key={g.name}>{g.name}<span>{g.met?"Minimum met":g.gap+" points to go"} · {g.verified} approved</span></li>)}</ul></>:<p>Ask your admin to assign your institution and admission rules.</p>}
      <Link to="/student/passport">View points by category</Link></Panel>
    <Panel><h2>Needs your action</h2>{actions.length?<ul className="home-list">{actions.map(a=><li key={a.id}><span><strong>{a.title}</strong><small>{a.why}</small></span><Link to={a.to}>{a.action}</Link></li>)}</ul>:<p>You are up to date. Add your next activity when you are ready.</p>}
    {passport.ruleSet && <button className="primary-action" onClick={()=>setClaimOpen(true)}>Add activity</button>}</Panel>
    <div className="overview-metrics">{[
      {to:"requests",title:"Leave days left",value:Math.max(0,balance.day_limit-balance.used),icon:<Clock/>},
      {to:"certificates",title:"Certificates",value:certs.length,icon:<Award/>},
      {to:"profile",title:"Profile complete",value:pct+"%",icon:<UserRound/>},
      {to:"resume",title:"Resume",value:"Open preview",icon:<FileText/>}
    ].map(m=><Link to={"/student/"+m.to} key={m.to}><Metric {...m}/></Link>)}</div>
    <div className="overview-pair"><Panel><h2>Recent activity</h2>{passport.claims.length?<ul className="home-list">{[...passport.claims].sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,4).map(c=><li key={c.id}>{c.title}<small>{claimStatus(c)}</small></li>)}</ul>:<p>Your first activity will appear here once saved.</p>}<Link to="/student/passport">View activity history</Link></Panel>
    <Panel><h2>Upcoming opportunities</h2>{feed.length?feed.map(item=><p key={item.id}><Compass size={14}/> <a href={item.link} target="_blank" rel="noreferrer">{item.title}</a></p>):<p>No opportunities have been published yet.</p>}<Link to="/student/courses">Browse courses and contests</Link></Panel></div>
    <details><summary>Academic record and account activity</summary><p>Good {greeting}, {user.name}. <Flame size={14}/> {streak} day streak.</p><p>{requests.filter(r=>r.status==="approved").length} approved leave requests · {certs.filter(c=>c.trust_level==="Faculty-verified").length} faculty-verified certificates · {certs.filter(c=>c.trust_level==="Issuer-verified").length} issuer-verified certificates</p>
    <div className="row"><Button onClick={()=>void downloadPassportStatement(passport,profile).catch(e=>toast.error(errorText(e)))}><Download size={15}/>Points statement PDF</Button><Link to={portfolio?.portfolio_public?"/u/"+portfolio.username:"/student/portfolio"}>Portfolio</Link></div></details>
    {claimOpen && <ClaimModal categories={passport.summary.categories} eventTypes={balance.event_types} onClose={()=>setClaimOpen(false)} onSuccess={()=>again(n=>n+1)}/>}
  </div>;
}

function Sparkline({ points }: { points: number[] }) {
  if (!points.length) return <p>No request activity yet.</p>;
  const max = Math.max(1, ...points);
  return (
    <svg
      width="100%"
      height="64"
      viewBox="0 0 300 64"
      preserveAspectRatio="none"
      role="img"
      aria-label={"Requests per day: " + points.join(", ")}
    >
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
        points={points
          .map(
            (v, i) =>
              (i * 300) / Math.max(1, points.length - 1) +
              "," +
              (60 - (v / max) * 54),
          )
          .join(" ")}
      />
    </svg>
  );
}
