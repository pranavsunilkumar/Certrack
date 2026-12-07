import { Lock } from "lucide-react";
import { TrustBadge } from "./passport";
import { Award, Pencil, UserRound, GraduationCap, Link2 } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Modal } from "./workflow";
import { dayDiff, Ring, initials } from "./overview";
import { label } from "./ui";
import { api, session } from "./data";
import { toast } from "sonner";
import {
  PortfolioSettings,
  CertificateShare,
  Gap,
  Feed,
  type Job,
} from "./showcase";
import type { Page } from "./convenience";
import { Expiry, download } from "./convenience";
import { Proof, Thumbnail } from "./workflow";
import { useState } from "react";
import type { Fields, RecordItem } from "./data";
import {
  Button,
  Chips,
  Editor,
  Empty,
  Loader,
  Panel,
  RequestCard,
  useChange,
  type FormSpec,
} from "./ui";
import { DeleteDialog } from "./components/ui/alert-dialog";
const str = (key: string): FormSpec => ({ key });
export function Profile({
  role,
  onName,
}: {
  role: "student" | "teacher";
  onName: (name: string) => void;
}) {
  const { version, change, busy } = useChange();
  return (
    <div className="stack">
      <Loader<Fields> path={"/" + role + "/profile"} version={version}>
        {(profile) => (
          <ProfileForm
            profile={profile}
            role={role}
            busy={busy}
            save={async (draft) => {
              const ok = await change(
                "/" + role + "/profile",
                "PUT",
                draft,
                "Profile saved",
              );
              if (ok) onName(draft.name);
              return ok;
            }}
          />
        )}
      </Loader>
      {role === "student" && <PortfolioSettings />}
    </div>
  );
}
function ProfileForm({
  profile,
  role,
  busy,
  save,
}: {
  profile: Fields;
  role: string;
  busy: boolean;
  save: (draft: Fields) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false),
    [draft, setDraft] = useState(profile);
  const groups =
    role === "student"
      ? [
          {
            name: "Personal",
            icon: UserRound,
            help: "Your contact and personal details.",
            keys: "name date_of_birth gender phone address city state",
          },
          {
            name: "Academic",
            icon: GraduationCap,
            help: "Your institute and academic record.",
            keys: "institute department roll_number degree branch college graduation_year cgpa",
          },
          {
            name: "Links and skills",
            icon: Link2,
            help: "Introduce yourself and share your work.",
            keys: "linkedin github skills bio",
          },
        ]
      : [
          {
            name: "Personal",
            icon: UserRound,
            help: "Your contact details.",
            keys: "name phone",
          },
          {
            name: "Academic",
            icon: GraduationCap,
            help: "Your teaching appointment.",
            keys: "institute department designation employee_id",
          },
        ];
  const keys = groups.flatMap((g) => g.keys.split(" ")),
    pct = Math.round(
      (100 * keys.filter((k) => String(draft[k] ?? "").trim()).length) /
        keys.length,
    ),
    dirty = keys.some((k) => draft[k] !== profile[k]);
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        if (
          await save(
            Object.fromEntries(
              keys.map((k) => [k, String(draft[k] ?? "").trim()]),
            ),
          )
        )
          setEditing(false);
      }}
    >
      <Panel>
        <div className="row spread">
          <div className="row">
            <span className="avatar large">{initials(draft.name || "")}</span>
            <div>
              <h2>{draft.name}</h2>
              <p>
                {[draft.institute, draft.department]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          </div>
          <div className="row">
            <Ring value={pct} max={100} caption={pct + "%"} />
            <small>Profile complete</small>
            {editing ? (
              <button className="liquid-glass" disabled={busy}>
                Save profile
              </button>
            ) : (
              <button
                type="button"
                className="liquid-glass"
                onClick={(e) => {
                  e.preventDefault();
                  setEditing(true);
                }}
              >
                <Pencil size={15} /> Edit
              </button>
            )}
          </div>
        </div>
      </Panel>
      <div className="profile-groups">
        {groups.map((g) => (
          <Panel key={g.name}>
            <g.icon />
            <h3>{g.name}</h3>
            <p>{g.help}</p>
            <div className="form-grid">
              {g.keys.split(" ").map((k) => (
                <label key={k}>
                  {label(k)}
                  {editing ? (
                    k === "bio" || k === "address" ? (
                      <textarea
                        value={draft[k] || ""}
                        maxLength={k === "bio" ? 2000 : undefined}
                        onChange={(e) =>
                          setDraft({ ...draft, [k]: e.target.value })
                        }
                      />
                    ) : (
                      <input
                        readOnly={role==="teacher" && k==="department"}
                        title={role==="teacher" && k==="department"?"Assigned by an admin":undefined}
                        required={k === "name"}
                        type={
                          (
                            {
                              date_of_birth: "date",
                              phone: "tel",
                              linkedin: "url",
                              github: "url",
                            } as Fields
                          )[k] || "text"
                        }
                        value={draft[k] || ""}
                        onChange={(e) =>
                          setDraft({ ...draft, [k]: e.target.value })
                        }
                      />
                    )
                  ) : k === "skills" ? (
                    <span className="chips">
                      {(draft[k] || "")
                        .split(",")
                        .filter(Boolean)
                        .map((x) => (
                          <span key={x} className="badge liquid-glass">
                            {x.trim()}
                          </span>
                        ))}
                    </span>
                  ) : (
                    <strong>
                      {String(draft[k] || "—").slice(
                        0,
                        k === "date_of_birth" ? 10 : undefined,
                      )}
                    </strong>
                  )}
                  {editing && k === "bio" && (
                    <small>{(draft[k] || "").length}/2000</small>
                  )}
                </label>
              ))}
            </div>
          </Panel>
        ))}
      </div>
      {dirty && (
        <div className="save-bar liquid-glass row spread">
          <span>Unsaved profile changes</span>
          <button disabled={busy}>Save changes</button>
        </div>
      )}
    </form>
  );
}
function useComposer() {
  const [params, set] = useSearchParams();
  return {
    opened: params.has("new"),
    toggle: (open: boolean) => {
      const next = new URLSearchParams(params);
      if (open) next.set("new", "1");
      else next.delete("new");
      set(next, { replace: !open });
    },
  };
}
export function Certificates() {
  const { version, change, busy } = useChange(),
    path = "/student/certificates";
  const { opened, toggle } = useComposer(),
    [sort, sortBy] = useState("Newest"),
    [view, setView] = useState<RecordItem>(),
    [editingCert, setEditingCert] = useState<RecordItem>();
  const [rev, bump] = useState(0);
  const [q, search] = useState(()=>new URLSearchParams(location.search).get("q") || ""),
    [tag, filter] = useState("");
  return (
    <div className="stack">
      {opened && (
        <Modal title="Add a certificate" drawer close={() => toggle(false)}>
          <Editor
            submit="Add certificate"
            busy={busy}
            fields={[
              { key: "name", required: true },
              str("organization"),
              { key: "link", type: "url" },
              { key: "issue_date", type: "date" },
              { key: "expiry_date", type: "date" },
              str("credential_id"),
              { key: "tags", type: "tags" },
              { key: "attachment", type: "file" },
              { key: "thumbnail", type: "file" },
            ]}
            onSave={async (_, data) => {
              const ok = await change(path, "POST", data, "Certificate added");
              if (ok) toggle(false);
              return ok;
            }}
          />
        </Modal>
      )}
      <input
        aria-label="Search certificates"
        placeholder="Search certificates or organizations"
        value={q}
        onChange={(e) => search(e.target.value)}
      />
      <Loader<RecordItem[]> path={path} version={version + rev}>
        {(all) => (
          <>
            <div className="summary-strip liquid-glass">
              <span>
                <b>{all.length}</b> total certificates
              </span>
              <span>
                <b>
                  {
                    all.filter(
                      (r) =>
                        dayDiff(r.expiry_date) >= 0 &&
                        dayDiff(r.expiry_date) <= 30,
                    ).length
                  }
                </b>{" "}
                expiring soon
              </span>
              <span>
                <b>{all.filter((r) => dayDiff(r.expiry_date) < 0).length}</b>{" "}
                expired
              </span>
            </div>
            <div className="row spread">
              <Chips
                options={[
                  "All tags",
                  ...new Set(all.flatMap((r) => r.tags || [])),
                ]}
                value={tag || "All tags"}
                set={(v) => filter(v === "All tags" ? "" : v)}
              />
              <label>
                Sort by
                <select value={sort} onChange={(e) => sortBy(e.target.value)}>
                  {["Newest", "Oldest", "Title"].map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </label>
            </div>
          </>
        )}
      </Loader>
      <Loader<RecordItem[]>
        path={path + "?" + new URLSearchParams({ q, tag })}
        version={version + rev}
      >
        {(rows) =>
          rows.length ? (
            <div className="certificate-grid">
              {[...rows]
                .sort((a, b) =>
                  sort === "Title"
                    ? (a.name || "").localeCompare(b.name || "")
                    : (sort === "Newest" ? -1 : 1) *
                      (a.issue_date || "").localeCompare(b.issue_date || ""),
                )
                .map((r) => (
                  <Panel key={r.id}>
                    {!r.thumbnail_url && (
                      <span className="icon-tile">
                        <Award />
                      </span>
                    )}
                    <h3>{r.name}</h3>
                    <p>{r.organization}</p>
                    <TrustBadge
                      level={r.trust_level}
                      verifier={r.verifier}
                      revokedAt={r.revoked_at}
                      revokeReason={r.revoke_reason}
                    />
                    {r.thumbnail_url && (
                      <Thumbnail
                        path={r.thumbnail_url}
                        name={r.name || "Certificate"}
                      />
                    )}{" "}
                    {r.file_url && <Proof r={r} thumbnail={!r.thumbnail_url} />}
                    {r.issue_date && <p>Issued {r.issue_date}</p>}
                    {r.expiry_date && <Expiry date={r.expiry_date} />}
                    <div className="chips">
                      {r.tags?.map((t) => (
                        <span key={t} className="badge liquid-glass">
                          {t}
                        </span>
                      ))}
                    </div>
                    {r.credential_id && (
                      <p>Credential ID · {r.credential_id}</p>
                    )}
                    <div className="row mt-4 certificate-actions">
                      <Button onClick={() => setView(r)}>View</Button>
                      <Button onClick={() => setEditingCert(r)}>
                        {r.trust_level && r.trust_level !== "Self-declared" && (
                          <Lock size={13} />
                        )}{" "}
                        Edit
                      </Button>
                      {r.is_public && (
                        <Button
                          onClick={() =>
                            void navigator.clipboard
                              .writeText(
                                location.origin + "/verify/" + r.verify_code,
                              )
                              .then(
                                () => toast.success("Verification link copied"),
                                () => toast.error("Clipboard unavailable"),
                              )
                          }
                        >
                          Copy verify link
                        </Button>
                      )}
                      {r.link && /^https?:\/\//i.test(r.link) && (
                        <a
                          className="list-link"
                          href={r.link}
                          target="_blank"
                          rel="noreferrer"
                        >
                          View credential ↗
                        </a>
                      )}
                      <CertificateShare
                        c={r}
                        refresh={() => bump((n) => n + 1)}
                      />
                      <DeleteDialog
                        name={r.name!}
                        disabled={busy}
                        onDelete={() =>
                          void change(
                            path + "/" + r.id,
                            "DELETE",
                            undefined,
                            "Certificate deleted",
                          )
                        }
                      />
                    </div>
                  </Panel>
                ))}
            </div>
          ) : (
            <Empty>
              {q || tag ? (
                "No certificates match your filters."
              ) : (
                <>
                  Your certificate vault is ready.{" "}
                  <Button onClick={() => toggle(true)}>
                    Add your first certificate
                  </Button>
                </>
              )}
            </Empty>
          )
        }
      </Loader>
      {editingCert && (
        <Modal
          title="Edit certificate"
          close={() => setEditingCert(undefined)}
        >
          {editingCert.trust_level &&
            editingCert.trust_level !== "Self-declared" && (
              <p className="badge liquid-glass error">
                <Lock size={13} /> This certificate is{" "}
                {editingCert.trust_level}. Editing returns it to Self-declared
                and reverses linked points until re-verified.
              </p>
            )}
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              const ok = await change(
                path + "/" + editingCert.id,
                "PUT",
                {
                  name: String(fd.get("name") || ""),
                  organization: String(fd.get("organization") || ""),
                  credential_id: String(fd.get("credential_id") || ""),
                },
                "Certificate updated",
              );
              if (ok) {
                setEditingCert(undefined);
                bump((n) => n + 1);
              }
            }}
          >
            <label>
              Name *
              <input name="name" required defaultValue={editingCert.name} />
            </label>
            <label>
              Organization
              <input
                name="organization"
                defaultValue={editingCert.organization || ""}
              />
            </label>
            <label>
              Credential ID
              <input
                name="credential_id"
                defaultValue={editingCert.credential_id || ""}
              />
            </label>
            <Button disabled={busy}>Save changes</Button>
          </form>
        </Modal>
      )}
      {view && (
        <Modal
          title={view.name || "Certificate"}
          close={() => setView(undefined)}
        >
          <p>{view.organization}</p>
          <p>Issued {view.issue_date || "—"}</p>
          {view.expiry_date && <Expiry date={view.expiry_date} />}
          <p>{view.credential_id}</p>
          {view.file_url && <Proof r={view} thumbnail />}
          {view.link && /^https?:/.test(view.link) && (
            <a href={view.link} target="_blank" rel="noreferrer">
              View credential ↗
            </a>
          )}
        </Modal>
      )}
    </div>
  );
}
export function StudentRequests() {
  const { version, change, busy } = useChange(),
    path = "/student/requests";
  const { opened, toggle } = useComposer(),
    [status, setStatus] = useState("All");
  return (
    <div className="stack">
      <Loader<{
        used: number;
        day_limit: number;
        event_types: string[];
      }>
        path="/student/balance"
        version={version}
      >
        {(b) => (
          <>
            <Panel>
              <div className="row">
                <svg
                  width="54"
                  height="54"
                  viewBox="0 0 54 54"
                  aria-hidden="true"
                >
                  <circle
                    cx="27"
                    cy="27"
                    r="23"
                    fill="none"
                    stroke="#ffffff26"
                    strokeWidth="3"
                  />
                  <circle
                    cx="27"
                    cy="27"
                    r="23"
                    fill="none"
                    stroke="white"
                    strokeWidth="3"
                    pathLength="100"
                    strokeDasharray={
                      Math.min(100, (b.used * 100) / Math.max(1, b.day_limit)) +
                      " 100"
                    }
                    transform="rotate(-90 27 27)"
                  />
                </svg>
                <div>
                  <h3>
                    {b.used} of {b.day_limit} days used
                  </h3>
                  <p>
                    {Math.max(0, b.day_limit - b.used)} days left · Academic
                    year {new Date().getFullYear()}
                  </p>
                </div>
              </div>
            </Panel>
            {opened && (
              <Modal title="New request" drawer close={() => toggle(false)}>
                <Editor
                  balance={b}
                  submit="Submit request"
                  busy={busy}
                  fields={[
                    { key: "event_name", required: true },
                    {
                      key: "type",
                      options: b.event_types,
                    },
                    { key: "start_date", type: "date", required: true },
                    { key: "end_date", type: "date", required: true },
                    { key: "proof", type: "file" },
                    { key: "notes", type: "textarea" },
                  ]}
                  onSave={async (_, data) => {
                    const ok = await change(
                      path,
                      "POST",
                      data,
                      "Request submitted for review",
                    );
                    if (ok) toggle(false);
                    return ok;
                  }}
                />
              </Modal>
            )}
          </>
        )}
      </Loader>
      <Loader<RecordItem[]> path={path} version={version}>
        {(rows) =>
          rows.length ? (
            <>
              <div className="chips">
                {["All", "Pending", "Approved", "Rejected", "Withdrawn"].map(
                  (v) => (
                    <button
                      className="chip liquid-glass"
                      key={v}
                      aria-pressed={status === v}
                      onClick={() => setStatus(v)}
                    >
                      {v} ·{" "}
                      {
                        rows.filter(
                          (r) => v === "All" || r.status === v.toLowerCase(),
                        ).length
                      }
                    </button>
                  ),
                )}
              </div>
              <div className="request-timeline">
                {!rows.some(
                  (r) => status === "All" || r.status === status.toLowerCase(),
                ) && <Empty>No requests with this status.</Empty>}
                {rows
                  .filter(
                    (r) =>
                      status === "All" || r.status === status.toLowerCase(),
                  )
                  .map((r) => (
                    <RequestCard key={r.id} r={r}>
                      {r.status === "pending" && (
                        <DeleteDialog
                          name={r.event_name || "request"}
                          action="Withdraw"
                          description="Withdrawal closes this request. You can submit a new request later."
                          disabled={busy}
                          onDelete={() =>
                            void change(
                              path + "/" + r.id + "/withdraw",
                              "POST",
                              undefined,
                              "Request withdrawn",
                            )
                          }
                        />
                      )}
                    </RequestCard>
                  ))}
              </div>
            </>
          ) : (
            <Empty>
              Submitted requests and teacher decisions will appear here.
            </Empty>
          )
        }
      </Loader>
    </div>
  );
}
export function Courses() {
  return <Feed />;
}
function certificateLines(records: RecordItem[]) {
  return records.map(c => [
    c.name, c.organization,
    "[" + (c.revoked_at ? "Verification revoked" : c.trust_level || "Self-declared") + "]",
  ].filter(Boolean).join(" · ")).join("\n");
}

function ResumeEditor({
  profile,
  certs,
  jobs,
}: {
  profile: Fields;
  certs: RecordItem[];
  jobs: Job[];
}) {
  const [draft, set] = useState({
    name: profile.name || "",
    education: [
      profile.degree,
      profile.branch,
      profile.college,
      profile.graduation_year,
    ]
      .filter(Boolean)
      .join(" · "),
    summary: profile.bio || "",
    skills: profile.skills || "",
    experience: "",
    certificates: certs
      .map((c) => [c.name, c.organization].filter(Boolean).join(" · "))
      .join("\n"),
  });
  const [role, setRole] = useState(jobs[0]?.name || "");
  const job = jobs.find((j) => j.name === role);
  const [selected, choose] = useState(certs.map((c) => c.id));
  const picked = certs.filter((c) => selected.includes(c.id)),
    values = {
      ...draft,
      certificates: certificateLines(picked),
    };
  const sections = [
    ["Summary", values.summary],
    ["Education", values.education],
    ["Skills", values.skills],
    ["Experience", values.experience],
    ["Certificates", values.certificates],
  ].filter(([, v]) => v.trim());
  async function exportPdf() {
    if (!session()?.demo) {
      // Keep each selection field within the API's standard 16,000-character limit.
      const ids = picked.map(c => c.id);
      const selection: Fields = {certificate_ids:""};
      for (let i=0; i<ids.length; i+=400) {
        selection[i === 0 ? "certificate_ids" : "certificate_ids_"+i] = ids.slice(i,i+400).join(",");
      }
      await download("/student/resume.pdf", "CerTrack-resume.pdf", {
        name:values.name, education:values.education, summary:values.summary,
        skills:values.skills, experience:values.experience, role, ...selection,
      });
      return;
    }
    try {
      const current = await api<RecordItem[]>("/student/certificates");
      const currentLines = certificateLines(current.filter(c => selected.includes(c.id)));
      const { jsPDF } = await import("jspdf");
      const doc = new jsPDF();
      let y = 22;
      function write(value: string, size: number) {
        doc.setFontSize(size);
        for (const line of doc.splitTextToSize(value, 170)) {
          if (y > 275) {
            doc.addPage();
            y = 22;
          }
          doc.text(line, 20, y);
          y += size * 0.5;
        }
        y += 3;
      }
      write(values.name, 24);
      write(role, 13);
      for (const [heading, text] of sections) {
        const body = heading === "Certificates" ? currentLines : text;
        if (!body.trim()) continue;
        write(heading, 14);
        write(body, 11);
      }
      doc.save("CerTrack-resume.pdf");
      toast.success("Resume downloaded");
    } catch {
      toast.error("Could not generate the PDF. Please try again.");
    }
  }
  return (
    <div className="resume-split">
      <div className="stack">
        {[
          ["Basics", "name", "summary", "experience"],
          ["Education", "education"],
          ["Skills", "skills"],
          ["Certificates"],
          ["Target role"],
        ].map(([group, ...keys], i) => (
          <details className="panel liquid-glass" key={group} open={i === 0}>
            <summary>
              {i + 1}. {group}
            </summary>
            <div className="stack">
              {keys.map((k) => (
                <label key={k}>
                  {label(k)}
                  {k === "name" ? (
                    <input
                      value={draft.name}
                      onChange={(e) => set({ ...draft, name: e.target.value })}
                    />
                  ) : (
                    <textarea
                      value={draft[k as keyof typeof draft]}
                      onChange={(e) => set({ ...draft, [k]: e.target.value })}
                    />
                  )}
                </label>
              ))}
              {group === "Certificates" &&
                (certs.length ? (
                  certs.map((c) => (
                    <label key={c.id} className="row">
                      <input
                        type="checkbox"
                        checked={selected.includes(c.id)}
                        onChange={(e) =>
                          choose(
                            e.target.checked
                              ? [...selected, c.id]
                              : selected.filter((id) => id !== c.id),
                          )
                        }
                      />
                      <span>{c.name}</span>
                      <TrustBadge level={c.trust_level} verifier={c.verifier} revokedAt={c.revoked_at} />
                    </label>
                  ))
                ) : (
                  <p>Add a certificate to include it here.</p>
                ))}
              {group === "Target role" && (
                <label>
                  Target role
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                  >
                    {jobs.map((j) => (
                      <option key={j.name}>{j.name}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          </details>
        ))}
      </div>
      <div className="resume-preview stack">
        <div className="row spread">
          <h3>Live preview</h3>
          <Button onClick={() => void exportPdf()}>Download PDF</Button>
        </div>
        <article className="resume-paper">
          <h2>{values.name}</h2>
          <p>{role}</p>
          {sections.map(([heading, body]) => (
            <section key={heading}>
              <h3>{heading}</h3>
              <p>{body}</p>
            </section>
          ))}
        </article>
        <Gap
          job={job}
          skills={[
            ...draft.skills.split(/[,;\n]/),
            ...picked.flatMap((c) => c.tags || []),
          ]}
        />
      </div>
    </div>
  );
}
export function Resume() {
  return (
    <Loader<Fields> path="/student/profile">
      {(p) => (
        <Loader<RecordItem[]> path="/student/certificates">
          {(c) => (
            <Loader<Page<Job>> path="/student/roles?limit=100">
              {(j) => <ResumeEditor profile={p} certs={c} jobs={j.rows} />}
            </Loader>
          )}
        </Loader>
      )}
    </Loader>
  );
}
