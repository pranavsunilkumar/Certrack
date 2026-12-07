import { TrustBadge } from "./passport";
import { BookOpen, Trophy, Bookmark } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { Brand } from "./brand";
import { Panel, Editor, Button, Chips, Empty, Loader, useChange } from "./ui";
import { Listing } from "./power";
import { Pager, type Page } from "./convenience";
import { Modal } from "./workflow";
import { type RecordItem, type Fields } from "./data";
import { toast } from "sonner";
import { DeleteDialog } from "./components/ui/alert-dialog";
export function CertificateShare({
  c,
  refresh,
}: {
  c: RecordItem;
  refresh: () => void;
}) {
  const [open, set] = useState(false),
    { change, busy } = useChange(),
    url = location.origin + "/verify/" + c.verify_code;
  return (
    <>
      <Button onClick={() => set(true)}>Sharing</Button>
      {open && (
        <Modal title="Certificate sharing" close={() => set(false)}>
          <p>
            {c.is_public
              ? "Anyone with the link can verify this certificate."
              : "This certificate is private."}
          </p>
          <Button
            disabled={busy}
            onClick={async () => {
              if (
                await change(
                  "/student/certificates/" + c.id + "/visibility",
                  "PUT",
                  { value: String(!c.is_public) },
                  "Visibility saved",
                )
              )
                refresh();
            }}
          >
            {c.is_public ? "Make private" : "Make public"}
          </Button>
          {c.is_public && (
            <div className="stack">
              <QRCodeSVG value={url} size={160} marginSize={4} />
              <Link to={"/verify/" + c.verify_code}>
                Open verification page
              </Link>
              <Button
                onClick={() => {
                  navigator.clipboard
                    .writeText(url)
                    .then(() => toast.success("Link copied"))
                    .catch(() =>
                      toast.error("Copy the URL from the verification page"),
                    );
                }}
              >
                Copy link
              </Button>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
export function PortfolioSettings() {
  const { change, busy, version } = useChange();
  return (
    <Loader<{ username: string; portfolio_public: boolean }>
      path="/student/portfolio"
      version={version}
    >
      {(p) => (
        <div className="settings-split">
          <Editor
            title="Public portfolio"
            submit="Save privacy settings"
            busy={busy}
            initial={{
              username: p.username || "",
              visibility: p.portfolio_public ? "Public" : "Private",
            }}
            fields={[
              { key: "username" },
              { key: "visibility", options: ["Private", "Public"] },
            ]}
            onSave={(b) =>
              change(
                "/student/portfolio",
                "PUT",
                {
                  username: b.username,
                  visible: String(b.visibility === "Public"),
                },
                "Privacy settings saved",
              )
            }
          />
          <Panel>
            <BookOpen />
            <h3>Portfolio visibility</h3>
            <p>
              {p.portfolio_public
                ? "Your profile and public certificates can be shared with this link."
                : "Your portfolio is private. Choose a username and make it public when you are ready to share."}
            </p>
            {p.portfolio_public && (
              <Link to={"/u/" + p.username}>Open portfolio ↗</Link>
            )}
          </Panel>
        </div>
      )}
    </Loader>
  );
}
export function PublicRecord({ portfolio = false }: { portfolio?: boolean }) {
  const { code, username } = useParams(),
    [page, go] = useState(1),
    [q, search] = useState("");
  return (
    <main className="auth-screen">
      <section className="auth-card public-record liquid-glass stack">
        <Brand />
        {portfolio ? (
          <Loader<{ profile: Fields; certificates: Page<RecordItem> }>
            path={
              "/public/portfolio/" +
              encodeURIComponent(username || "") +
              "?" +
              new URLSearchParams({ page: String(page), q })
            }
          >
            {({ profile: p, certificates: c }) => (
              <>
                <h1>{p.name}</h1>
                {(p.institute || p.usn) && (
                  <p className="muted">
                    {[p.institute, p.usn].filter(Boolean).join(" · ")}
                    {p.verified_total !== undefined
                      ? ` · ${p.verified_total} verified activity pts`
                      : ""}
                  </p>
                )}
                <p>{p.bio}</p>
                <p>{p.skills}</p>
                <div className="row">
                  {["linkedin", "github"].map(
                    (k) =>
                      /^https?:\/\//i.test(p[k]) && (
                        <a key={k} href={p[k]} rel="noreferrer" target="_blank">
                          {k === "github" ? "GitHub" : "LinkedIn"} ↗
                        </a>
                      ),
                  )}
                  {p.statement_code && (
                    <Link to={"/verify/" + p.statement_code}>
                      Verify activity statement ↗
                    </Link>
                  )}
                </div>
                <h3>Certificates</h3>
                <label>Search certificates
                <input
                  aria-label="Search public certificates"
                  placeholder="Search certificates"
                  value={q}
                  onChange={(e) => {
                    search(e.target.value);
                    go(1);
                  }}
                />
                </label>
                {c.rows.length ? (
                  c.rows.map((r) => (
                    <div key={r.verify_code} className="row spread">
                      <Link to={"/verify/" + r.verify_code}>
                        {r.name} · {r.organization}
                      </Link>
                      <TrustBadge level={r.trust_level} verifier={r.verifier} revokedAt={r.revoked_at} />
                    </div>
                  ))
                ) : (
                  <p>No public certificates found.</p>
                )}
                <Pager page={page} set={go} total={c.total} />
              </>
            )}
          </Loader>
        ) : (
          <Loader<Fields & { verified_count?: number; verified_total?: number }>
            path={"/public/verify/" + encodeURIComponent(code || "")}
          >
            {(r) =>
              r.kind === "statement" ? (
                <>
                  <h1>Activity points statement</h1>
                  <p>{r.current ? "Current · This statement matches the verified record." : "Out of date · Ask the student for a new statement."}</p>
                  {r.issued_at && <p>Issued {String(r.issued_at).slice(0,10)} · Rule version {r.rule_version}</p>}
                </>
              ) : (
                <>
                  <small>Recorded on CerTrack</small>
                  <h1>{r.name}</h1>
                  <p>{r.holder}</p>
                  <p>
                    {r.organization} · {r.issue_date}
                  </p>
                  <div className="row">
                    <TrustBadge
                      level={r.trust_level}
                      verifier={r.verifier}
                      revokedAt={r.revoked_at}
                      revokeReason={r.revoke_reason}
                    />
                    {r.verifier && !r.revoked_at && r.trust_level==="Faculty-verified" && (
                      <small className="muted">Verified by {r.verifier}</small>
                    )}
                  </div>
                  {r.revoke_reason && (
                    <blockquote className="error">
                      Revoked: {r.revoke_reason}
                    </blockquote>
                  )}
                </>
              )
            }
          </Loader>
        )}
      </section>
    </main>
  );
}
type FeedItem = Fields & { bookmarked: boolean };
export function Feed({ admin = false }: { admin?: boolean }) {
  const { change, busy, version } = useChange(),
    [type, set] = useState("Course"),
    [topic, filter] = useState(""),
    [edit, pick] = useState<FeedItem>(),
    path = admin ? "/admin/feed" : "/student/feed";
  const fields = [
    { key: "title", required: true },
    { key: "type", options: ["Course", "Contest"] },
    { key: "topic" },
    { key: "link", type: "url", required: true },
    { key: "deadline", type: "date" },
    { key: "source" },
  ];
  return (
    <div className="stack">
      {admin && (
        <Editor
          title="Add feed item"
          submit="Save item"
          fields={fields}
          busy={busy}
          onSave={(b) => change(path, "POST", b, "Item saved")}
        />
      )}
      <Chips
        options={["Courses", "Contests"]}
        value={type === "Course" ? "Courses" : "Contests"}
        set={(v) => set(v === "Courses" ? "Course" : "Contest")}
      />
      <Loader<Page<{ topic: string }>>
        path={path + "/topics?limit=100"}
        version={version}
      >
        {(d) => (
          <Chips
            options={["All topics", ...d.rows.map((r) => r.topic)]}
            value={topic || "All topics"}
            set={(v) => filter(v === "All topics" ? "" : v)}
          />
        )}
      </Loader>
      <Listing<FeedItem>
        grid={type === "Contest" ? "contest-grid" : "course-grid"}
        key={type + topic}
        filters={{ type, topic }}
        path={path}
        version={version}
      >
        {(r) => (
          <Panel key={r.id}>
            <span className="icon-tile">
              {r.type === "Contest" ? <Trophy /> : <BookOpen />}
            </span>
            <small className="badge liquid-glass">
              {r.type} · {r.topic}
            </small>
            <h3>{r.title}</h3>
            <p>
              {r.source}{" "}
              {r.deadline &&
                (Date.parse(r.deadline.slice(0, 10)) <
                Date.parse(new Date().toISOString().slice(0, 10))
                  ? "· Closed"
                  : "· Closes in " +
                    Math.round(
                      (Date.parse(r.deadline.slice(0, 10)) -
                        Date.parse(new Date().toISOString().slice(0, 10))) /
                        86400000,
                    ) +
                    " days")}
            </p>
            <div className="row">
              <a
                className="list-link"
                href={r.link}
                target="_blank"
                rel="noreferrer"
              >
                Open ↗
              </a>
              {admin ? (
                <>
                  <Button onClick={() => pick(r)}>Edit</Button>
                  <DeleteDialog
                    name={r.title}
                    description="This removes the feed item and its bookmarks."
                    disabled={busy}
                    onDelete={() =>
                      void change(
                        path + "/" + r.id,
                        "DELETE",
                        undefined,
                        "Item removed",
                      )
                    }
                  />
                </>
              ) : (
                <Button
                  onClick={() =>
                    void change(
                      path + "/" + r.id + "/bookmark",
                      "POST",
                      { value: String(!r.bookmarked) },
                      "Bookmark updated",
                    )
                  }
                >
                  <Bookmark
                    size={14}
                    fill={r.bookmarked ? "currentColor" : "none"}
                  />
                  {r.bookmarked ? "Remove bookmark" : "Bookmark"}
                </Button>
              )}
            </div>
          </Panel>
        )}
      </Listing>
      {edit && (
        <Modal title="Edit feed item" close={() => pick(undefined)}>
          <Editor
            fields={fields}
            submit="Save changes"
            initial={edit}
            onSave={async (b) => {
              const ok = await change(
                path + "/" + edit.id,
                "PUT",
                b,
                "Item saved",
              );
              if (ok) pick(undefined);
              return ok;
            }}
          />
        </Modal>
      )}
    </div>
  );
}
export type Job = {
  name: string;
  skills: string[];
  certificates: string[];
  courses: string[];
};
export function Gap({ job, skills }: { job?: Job; skills: string[] }) {
  if (!job) return <Empty>No job-role requirements available.</Empty>;
  const known = new Set(skills.map((s) => s.trim().toLowerCase())),
    missing = job.skills.filter((s) => !known.has(s.toLowerCase())),
    covered = job.skills.length - missing.length;
  return (
    <Panel>
      <h3>Suggested for {job.name}</h3>
      <p>
        {covered} of {job.skills.length} skills covered
      </p>
      <progress aria-label="Skills covered for this role" value={covered} max={job.skills.length} />
      <p>
        {missing.length
          ? missing.map((s) => (
              <span className="badge liquid-glass" key={s}>
                {s}
              </span>
            ))
          : "All listed skills covered."}
      </p>
      <p>Suggested certificates · {job.certificates.join(", ")}</p>
      <p>Suggested courses</p>
      <ul>
        {[
          ...new Set([
            ...job.courses,
            ...(job.name.toLowerCase().includes("data")
              ? [
                  "Intro to SQL",
                  "Python basics",
                  "Machine Learning Crash Course",
                ]
              : job.name.toLowerCase().includes("front")
                ? [
                    "Learn web development",
                    "Responsive Web Design",
                    "Accessibility fundamentals",
                  ]
                : ["CS50x", "Git foundations", "Intro to SQL"]),
          ]),
        ]
          .slice(0, 3)
          .map((c) => (
            <li key={c}>{c}</li>
          ))}
      </ul>
    </Panel>
  );
}
