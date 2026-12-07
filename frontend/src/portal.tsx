import {
  Search, Menu, Bell as BellIcon, Upload, Globe,
  LayoutDashboard,
  Award,
  CalendarDays,
  BookOpen,
  FileText,
  UserRound,
  Clock,
  CheckCheck,
  XCircle,
  Users,
  School,
  ChartLine,
  History,
  Archive,
  LogOut,
  ShieldCheck,
  Scale,
} from "lucide-react";
import { ActivityPassport, TeacherClaims } from "./passport";
import { initials } from "./overview";
import { Overview } from "./overview";
import { resetDemo } from "./demo";
import { DeleteDialog } from "./components/ui/alert-dialog";
import { toast } from "sonner";
import { Feed, PortfolioSettings } from "./showcase";
import { VerificationBanner } from "./session-ui";
import { Audit, Deleted, Calendar, StudentDetail } from "./power";
import { Bell } from "./convenience";
import { ThemeSelect } from "./theme";
import { Modal, Decision } from "./workflow";
import { useState, useEffect, useRef, lazy, Suspense } from "react";
import {
  Link,
  Navigate,
  useParams,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { Brand } from "./brand";
import {
  signOut,
  session,
  storeSession,
  type User,
  type RecordItem,
} from "./data";
import { Button, Empty, Loader, RequestCard, Table, useChange } from "./ui";
import {
  Certificates,
  Profile,
  StudentRequests,
  Courses,
  Resume,
} from "./student";
const Admin = lazy(() =>
  import("./admin").then((m) => ({
    default: ({ tab }: { tab: string }) => {
      const View =
        {
          Feed: () => <Feed admin />,
          Audit: Audit,
          Deleted: Deleted,
          Dashboard: m.Dashboard,
          Rules: m.RulesEngine,
          Requests: m.AllRequests,
          Institutes: m.Institutes,
          Users: m.Users,
          Analytics: m.AnalyticsPage,
        }[tab] || m.Dashboard;
      return <View />;
    },
  })),
);
const groups = {
  student: {
    Workspace: ["Overview", "Passport", "Requests"],
    Records: ["Certificates", "Import"],
    Career: ["Resume", "Courses", "Portfolio"],
    System: ["Notifications", "Profile"],
  },
  teacher: {
    Workspace: ["Overview", "Claims", "Students"],
    Leave: ["Pending", "Approved", "Rejected", "Calendar"],
    System: ["Notifications", "Profile"],
  },
  admin: {
    Workspace: ["Overview", "Requests", "Users", "Institutes"],
    Management: ["Rules", "Analytics"],
    System: ["Audit", "Deleted", "Feed", "Notifications", "Profile"],
  },
};
const titles: Record<string, string> = {
  Overview: "Home", Passport: "Activity Passport", Certificates: "Certificate vault",
  Import: "Import past certificates", Courses: "Courses and contests", Resume: "Resume and skill gap",
  Pending: "Waiting for review", Approved: "Approved leave", Rejected: "Declined leave",
  Claims: "Activity reviews", Deleted: "Restore deleted items", Audit: "Audit log",
  Feed: "Feed management", Portfolio: "Public portfolio", Rules: "Activity rules",
};
const title = (tab: string) => titles[tab] || tab;
const tabInfo = {
  Import: [Upload, "Choose saved certificates to submit for activity points."],
  Portfolio: [Globe, "Choose what others can see on your public profile."],
  Notifications: [BellIcon, "Read updates about your records and requests."],
  Overview: [LayoutDashboard, "Your progress, next steps, and verified record."],
  Passport: [
    ShieldCheck,
    "Track graduation activity points, category caps, and verified ledger.",
  ],
  Certificates: [
    Award,
    "Manage credentials, trust labels, verification links, and expiry dates.",
  ],
  Requests: [
    CalendarDays,
    "Track your leave balance, event requests, and decisions.",
  ],
  Courses: [
    BookOpen,
    "Browse learning opportunities and upcoming competitions.",
  ],
  Resume: [FileText, "Build your resume from your verified academic record."],
  Profile: [UserRound, "Manage your personal and academic details."],
  Claims: [
    ShieldCheck,
    "Verify activity claims, check duplicate file hashes, and award points.",
  ],
  Pending: [Clock, "Review leave requests awaiting a decision."],
  Approved: [CheckCheck, "Browse approved leave and event requests."],
  Rejected: [XCircle, "Review declined requests and decision notes."],
  Students: [Users, "Explore student records and activity statements."],
  Calendar: [CalendarDays, "See approved absences by date."],
  Rules: [
    Scale,
    "Configure graduation rule sets, category caps, and accreditation exports.",
  ],
  Institutes: [School, "Maintain institutes and their leave policies."],
  Users: [Users, "Manage accounts and teaching roles."],
  Analytics: [ChartLine, "Explore activity and approval trends."],
  Audit: [History, "Inspect recent administrative activity."],
  Deleted: [Archive, "Review records available for restoration."],
  Feed: [BookOpen, "Manage courses and contests feed."],
} as const;
const slug = (tab: string) => tab.toLowerCase().replaceAll(" ", "-");
const legacyTabMap: Record<string, string> = {
  "Leave / event requests": "Requests",
  "Resume builder": "Resume",
  "Courses and contests": "Courses",
  "All requests": "Requests",
  "Audit log": "Audit",
  "Recently deleted": "Deleted",
};
function Queue({ status }: { status: string }) {
  const { version, change } = useChange();
  const [filters, set] = useState({ q: "", from: "", to: "", type: "" }),
    [selected, select] = useState<string[]>([]);
  return (
    <>
      <div className="form-grid">
        {Object.entries(filters).map(([k, v]) => (
          <label key={k}>
            {
              { q: "Student name", from: "From", to: "To", type: "Event type" }[
                k as keyof typeof filters
              ]
            }
            <input
              type={k === "from" || k === "to" ? "date" : "text"}
              value={v}
              onChange={(e) => {
                set({ ...filters, [k]: e.target.value });
                select([]);
              }}
            />
          </label>
        ))}
      </div>
      <Loader<RecordItem[]>
        path={
          "/teacher/requests?" + new URLSearchParams({ status, ...filters })
        }
        version={version}
      >
        {(rows) =>
          rows.length ? (
            <div className="queue-grid">
              {rows.map((r) => (
                <RequestCard key={r.id} r={r}>
                  {status === "pending" && (
                    <label>
                      <input
                        type="checkbox"
                        aria-label={"Select " + r.event_name}
                        checked={selected.includes(r.id)}
                        onChange={(e) =>
                          select(
                            e.target.checked
                              ? [...selected, r.id]
                              : selected.filter((id) => id !== r.id),
                          )
                        }
                      />
                    </label>
                  )}
                  {r.can_override && (
                    <Decision
                      override
                      action={status === "approved" ? "reject" : "approve"}
                      onDecide={(remark) =>
                        change(
                          "/teacher/requests/" +
                            r.id +
                            "/" +
                            (status === "approved" ? "reject" : "approve"),
                          "POST",
                          { remark, override: "true" },
                          "Decision updated",
                        )
                      }
                    />
                  )}{" "}
                  {status === "pending" &&
                    (["approve", "reject"] as const).map((action) => (
                      <Decision
                        key={action}
                        action={action}
                        onDecide={(remark) =>
                          change(
                            "/teacher/requests/" + r.id + "/" + action,
                            "POST",
                            { remark },
                            "Decision saved",
                          )
                        }
                      />
                    ))}
                </RequestCard>
              ))}
            </div>
          ) : (
            <Empty>
              {status === "pending"
                ? "You’re all caught up. New requests will appear here."
                : "No " + status + " requests yet."}
            </Empty>
          )
        }
      </Loader>
      {status === "pending" && !!selected.length && (
        <div className="bulk liquid-glass row">
          <span>{selected.length} selected</span>
          {(["approve", "reject"] as const).map((a) => (
            <Decision
              key={a}
              action={a}
              onDecide={async (remark) => {
                const ok = await change(
                  "/teacher/bulk/" + a,
                  "POST",
                  { ids: selected.join(","), remark },
                  "Bulk decision saved",
                );
                if (ok) select([]);
                return ok;
              }}
            />
          ))}
        </div>
      )}
    </>
  );
}
function PageMenu({ role, close, searching }: {
  role: User["role"];
  close: () => void;
  searching: boolean;
}) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (searching) input.current?.focus();
  }, [searching]);
  const navigate = useNavigate();
  const matches = (tab: string) => (title(tab) + " " + tab)
    .toLowerCase().includes(query.trim().toLowerCase());
  const sections = Object.entries(groups[role]).map(([name, items]) => ({
    name, items: items.filter(matches),
  })).filter(group => group.items.length > 0);

  return (
    <Modal title={searching ? "Search pages" : "All pages"} close={close}>
      {searching && (
        <label>
          Page name
          <input ref={input} value={query} onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && sections.length) {
                navigate("/" + role + "/" + slug(sections[0].items[0]));
                close();
              }
            }}
          />
        </label>
      )}
      <nav className="menu-links" aria-label="Available pages">
        {sections.map(group => (
          <section key={group.name}>
            <h2>{group.name}</h2>
            {group.items.map(t => (
              <Link key={t} to={"/" + role + "/" + slug(t)} onClick={close}>{title(t)}</Link>
            ))}
          </section>
        ))}
      </nav>
      {!sections.length && <p>No matching pages. Try another name.</p>}
    </Modal>
  );
}

export function Portal({ user, demo }: { user: User; demo: boolean }) {
  const [student, pick] = useState("");
  const [name, setName] = useState(user.name),
    [search] = useSearchParams(),
    navigate = useNavigate();
  const [menu, setMenu] = useState<"search" | "more" | null>(null);
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setMenu(current => current === "search" ? null : "search");
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  const options = Object.values(groups[user.role]).flat(),
    segment = useParams()["*"] || "",
    saved = sessionStorage.getItem("certrack.tab." + user.role);
  const legacy = search.get("tab"),
    mappedLegacy = legacy ? legacyTabMap[legacy] || legacy : null,
    tab =
      options.find((t) => slug(t) === segment) ||
      options.find((t) => t === mappedLegacy) ||
      options.find((t) => !segment && !legacy && slug(t) === saved) ||
      "Overview";
  useEffect(() => {
    if (segment === slug(tab))
      sessionStorage.setItem("certrack.tab." + user.role, segment);
  }, [segment, tab, user.role]);
  if (segment !== slug(tab))
    return <Navigate replace to={"/" + user.role + "/" + slug(tab)} />;
  function updateName(name: string) {
    setName(name);
    const s = session();
    if (s) storeSession({ ...s, user: { ...s.user, name } });
  }
  async function endSession(all = false) {
    try {
      await signOut(all);
    } catch {
      toast.error(
        all
          ? "Signed out here. Reconnect to revoke sessions on other devices."
          : "Signed out on this device.",
      );
    } finally {
      navigate("/login", { replace: true });
    }
  }
  let view;
  if (tab === "Overview") view = <Overview user={user} />;
  else if (tab === "Notifications") view = <Bell full />;
  else if (tab === "Portfolio") view = <PortfolioSettings />;
  else if (tab === "Import") view = <ActivityPassport key="import" importOnly />;
  else if (user.role === "admin" && tab === "Profile")
    view = (
      <section className="panel liquid-glass">
        <div className="row">
          <span className="avatar large">{initials(name)}</span>
          <div>
            <h2>{name}</h2>
            <p>{user.email}</p>
            <p>Administrator</p>
          </div>
        </div>
      </section>
    );
  else if (user.role === "admin")
    view = (
      <Suspense fallback={<div className="skeleton" />}>
        <Admin tab={tab} />
      </Suspense>
    );
  else if (tab === "Profile")
    view = <Profile role={user.role} onName={updateName} />;
  else if (user.role === "teacher")
    view =
      tab === "Claims" ? (
        <TeacherClaims />
      ) : tab === "Calendar" ? (
        <Calendar />
      ) : tab === "Students" ? (
        <Loader<RecordItem[]> path="/teacher/students">
          {(rows) => (
            <Table
              rows={rows}
              onRow={pick}
              columns={[
                "name",
                "roll_number",
                "degree",
                "branch",
                "certificates",
                "requests",
              ]}
            />
          )}
        </Loader>
      ) : (
        <Queue key={tab} status={tab.toLowerCase()} />
      );
  else {
    const View =
      {
        Passport: ActivityPassport,
        Certificates: Certificates,
        Requests: StudentRequests,
        Courses: Courses,
        Resume: Resume,
      }[tab] || Certificates;
    view = <View />;
  }
  function navLink(t: string, compact = false) {
    const Icon = tabInfo[t as keyof typeof tabInfo][0];
    return <Link key={t} aria-current={tab === t ? "page" : undefined} to={"/" + user.role + "/" + slug(t)}>
      <Icon size={18} aria-hidden="true" />{compact && t === "Passport" ? "Passport" : compact && t === "Claims" ? "Reviews" : title(t)}
    </Link>;
  }
  return (
    <div className="workspace-shell">
      <a className="skip-link" href="#page-content">Skip to content</a>
      <aside className="side-rail"><Brand />
        <nav aria-label="Main navigation">{Object.entries(groups[user.role]).map(([group, items]) =>
          <section key={group}><h2>{group}</h2>{items.map(t => navLink(t))}</section>
        )}</nav>
      </aside>
      <div className="workspace-body">
        <header className="workspace-bar">
          <button onClick={() => setMenu("search")}><Search size={16} />Search <kbd>⌘ / Ctrl K</kbd></button>
          <Bell /><ThemeSelect />
          <Link className="profile-link" to={"/" + user.role + "/profile"}><UserRound size={16} />Profile</Link>
        </header>
      <main id="page-content" tabIndex={-1} className="portal wrap">
        {!demo && user.email_verified === false && <VerificationBanner />}
        {demo && (
          <details className="demo-banner liquid-glass">
            <summary>Demo mode</summary>
            <DeleteDialog
              name="demo data"
              action="Reset demo data"
              disabled={false}
              description="Restore the sample records for all three demo roles on this device."
              onDelete={() => {
                void resetDemo()
                  .then(() => location.reload())
                  .catch(() => toast.error("Unable to reset demo data"));
              }}
            />
          </details>
        )}
        <header className="page-heading">
          <div className="row spread">
            <h1>{title(tab)}</h1>
            {user.role === "student" &&
              ["Certificates", "Requests"].includes(tab) && (
                <Link className="button liquid-glass" to={"?new=1"}>
                  <FileText size={15} />
                  {tab === "Certificates" ? "Add certificate" : "New request"}
                </Link>
              )}
          </div>
          <p>{tab === "Overview" ? {
            student: "Check your points and see what needs your attention.",
            teacher: "Review student claims and leave requests.",
            admin: "Monitor records and manage your institution.",
          }[user.role] : tabInfo[tab as keyof typeof tabInfo][1]}</p>
        </header>
        {view}
        {(tab === "Profile" ||
          (user.role === "admin" && tab === "Overview")) && (
          <div className="row"><Button onClick={() => void endSession()}><LogOut size={15} />Log out</Button>
          <Button onClick={() => void endSession(true)}>
            Log out of all devices
          </Button></div>
        )}
        {student && <StudentDetail id={student} close={() => pick("")} />}
      </main>
      </div>
      <nav className="bottom-nav" aria-label="Mobile navigation">
        {groups[user.role].Workspace.slice(0,3).map(t => navLink(t, true))}
        <button onClick={() => setMenu("more")}><Menu size={18} />More</button>
      </nav>
      {menu && <PageMenu role={user.role} searching={menu === "search"} close={() => setMenu(null)} />}
    </div>
  );
}
