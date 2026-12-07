import { RuleEditor } from "./passport-rules";
import { useState, useEffect, useId, useRef } from "react";
import {
  ShieldCheck,
  ShieldAlert,
  FileCheck2,
  PlusCircle,
  History,
  Download,
  Lock,
  AlertTriangle,
  Sparkles,
  Scale,
} from "lucide-react";
import { toast } from "sonner";
import {
  api,
  errorText,
  session,
  type Fields,
  type RecordItem,
} from "./data";
import { Button, Chips, Empty, Loader, Panel, useChange } from "./ui";
import { Modal, Proof } from "./workflow";
import { download } from "./convenience";

export type RuleCategory = {
  id: string;
  historical?: boolean;
  rule_set_id: string;
  group_name: string;
  name: string;
  points_by_level: Record<string, number>;
  cap: number;
  min_hours: number;
  required_evidence: string;
  verified_points?: number;
  pending_points?: number;
  remaining_cap?: number;
  claim_count?: number;
};

export type RuleSet = {
  version?: number;
  id: string;
  institution: string;
  name: string;
  admission_batch: string;
  student_type: "Regular" | "Lateral Entry";
  total_required: number;
  group_minimums: Record<string, number>;
  categories?: RuleCategory[];
};

export type ClaimRecord = {
  intake_stage?: "planned" | "proof" | "review";
  rule_version?: number;
  evidence_link?: string;
  effective_hours?: number;
  required_evidence?: string;
  id: string;
  user_id: string;
  category_id: string;
  category_name?: string;
  group_name?: string;
  category_cap?: number;
  title: string;
  organization?: string;
  level: string;
  start_date?: string;
  end_date?: string;
  hours: number;
  file_url?: string;
  file_name?: string;
  file_type?: string;
  file_hash?: string;
  certificate_id?: string;
  leave_request_id?: string;
  leave_status?: string;
  status: "pending" | "approved" | "rejected" | "revoked";
  trust_level: "Self-declared" | "Faculty-verified" | "Issuer-verified";
  points_claimed: number;
  points_awarded: number;
  flags?: string[];
  remark?: string;
  verifier?: string;
  verified_at?: string;
  revoked_at?: string;
  revoke_reason?: string;
  is_backfill?: boolean;
  verify_code: string;
  created_at: string;
  student?: string;
  usn?: string;
};

export type LedgerEntry = {
  id: string;
  claim_id: string;
  claim_title?: string;
  category_name?: string;
  points_delta: number;
  reason: string;
  verifier_name: string;
  created_at: string;
};

export type PassportData = {
  ruleSet: RuleSet;
  student: {
    admission_batch: string;
    student_type: string;
    statement_code: string;
  };
  claims: ClaimRecord[];
  ledger: LedgerEntry[];
  summary: {
    categories: RuleCategory[];
    groups: {
      name: string;
      verified: number;
      pending: number;
      minimum: number;
      gap: number;
      met: boolean;
    }[];
    verified_total: number;
    pending_total: number;
    total_required: number;
    gap: number;
    eligible: boolean;
  };
};

export function TrustBadge({
  level = "Self-declared",
  verifier,
  revokedAt,
  revokeReason,
}: {
  level?: string;
  verifier?: string;
  revokedAt?: string;
  revokeReason?: string;
}) {
  if (revokedAt) {
    return (
      <span
        className="badge liquid-glass trust-revoked"
        title={revokeReason ? `Revoked: ${revokeReason}` : "Verification revoked"}
      >
        <ShieldAlert size={13} /> Revoked
      </span>
    );
  }
  const cls =
    level === "Issuer-verified"
      ? "trust-issuer"
      : level === "Faculty-verified"
        ? "trust-faculty"
        : "trust-self";
  return (
    <span
      className={"badge liquid-glass " + cls}
      title={verifier ? `Verified by ${verifier}` : "Self-declared record"}
    >
      {level === "Self-declared" ? (
        <FileCheck2 size={13} />
      ) : (
        <ShieldCheck size={13} />
      )}{" "}
      {level}
    </span>
  );
}

export async function downloadPassportStatement(
  passport: PassportData,
  profile: Fields,
  apiPath = "/student/passport.pdf",
) {
  if (!session()?.demo) {
    await download(apiPath, "CerTrack-activity-statement.pdf");
    return;
  }
  try {
    const { jsPDF } = await import("jspdf");
    const teacherId=apiPath.split("/")[3];
    const issued=await api<{code:string;issued_at:string;passport:PassportData;profile:Fields}>(apiPath.startsWith("/teacher/")?"/teacher/statements":"/student/statements","POST",{student_id:teacherId||""});
    passport=issued.passport;
    profile=issued.profile;
    const doc = new jsPDF();
    let y = 20;
    const write = (text: string, size = 10, gap = 6) => {
      doc.setFontSize(size);
      for (const line of doc.splitTextToSize(text, 170)) {
        if (y > 276) {
          doc.addPage();
          y = 20;
        }
        doc.text(line, 20, y);
        y += gap;
      }
    };
    write("CerTrack Activity Points Statement", 20, 9);
    write("Issued "+issued.issued_at.slice(0,10)+" · Rule version "+(passport.ruleSet?.version||1));
    write(
      `Student: ${profile.name || "—"}   USN: ${profile.roll_number || "—"}`,
      11,
      6,
    );
    write(
      `Institution: ${profile.institute || "Unassigned institution"}   Department: ${profile.department || "CSE"}`,
      10,
      6,
    );
    write(
      `Rule Set: ${passport.ruleSet?.name || "AICTE Activity Points"} (${passport.student.student_type})`,
      10,
      6,
    );
    write(
      `Verify Code: ${issued.code}  (${location.origin}/verify/${issued.code})`,
      9,
      8,
    );
    write(
      `Verified Total: ${passport.summary.verified_total} / ${passport.summary.total_required} pts  |  Gap: ${passport.summary.gap} pts  |  Status: ${passport.summary.eligible ? "Eligible" : "In progress"}`,
      12,
      8,
    );
    write("CATEGORY BREAKDOWN", 12, 7);
    for (const c of passport.summary.categories) {
      write(
        `- [${c.group_name}] ${c.name}: ${c.verified_points || 0} / ${c.cap} pts`,
        9.5,
        5.5,
      );
    }
    y += 4;
    write("VERIFIED ACTIVITY RECORDS", 12, 7);
    const approved = passport.claims.filter((c) => c.status === "approved");
    if (!approved.length) write("No verified claims yet.", 10, 6);
    for (const c of approved) {
      write(
        `- ${c.title} (${c.organization || "—"}) | ${c.category_name} [${c.level}] | +${c.points_awarded} pts | ${c.trust_level}${c.verifier ? " by " + c.verifier : ""}`,
        9.5,
        5.5,
      );
    }
    doc.save("CerTrack-activity-statement.pdf");
    toast.success("Activity statement downloaded");
  } catch {
    toast.error("Could not generate statement PDF");
  }
}

export function ClaimModal({
  categories,
  eventTypes = ["Hackathon", "Competition", "Conference", "Workshop", "Sports", "Leave", "Other"],
  onClose,
  onSuccess,
}: {
  categories: RuleCategory[];
  eventTypes?: string[];
  onClose: () => void;
  onSuccess: () => void;
}) {
  categories = categories.filter(c=>!c.historical);
  const [step,setStep]=useState(1);
  const [catId, setCatId] = useState(categories[0]?.id || "");
  const cat = categories.find((c) => c.id === catId) || categories[0];
  const levels = Object.keys(cat?.points_by_level || {});
  const [level, setLevel] = useState(levels[0] || "");
  const [title, setTitle] = useState("");
  const [organization, setOrganization] = useState("");
  const [hours, setHours] = useState(String(cat?.min_hours || 6));
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [credentialId, setCredentialId] = useState("");
  const [link, setLink] = useState("");
  const [requestLeave, setRequestLeave] = useState(false);
  const [leaveType, setLeaveType] = useState(eventTypes[0] || "Hackathon");
  const [isBackfill, setIsBackfill] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const formRef = useRef<HTMLFormElement>(null);
  const stepHeading = useRef<HTMLParagraphElement>(null);
  const lastStep = useRef(step);
  const errorId = useId();
  const [invalidField, setInvalidField] = useState("");
  useEffect(() => {
    const field = invalidField && formRef.current?.elements.namedItem(invalidField);
    if (field instanceof HTMLElement) field.focus();
    else if (lastStep.current !== step) stepHeading.current?.focus();
    lastStep.current = step;
  }, [step, invalidField, err]);
  function fieldProps(name: string) {
    const invalid = !!err && invalidField === name;
    return {name, "aria-invalid": invalid || undefined, "aria-describedby": invalid ? errorId : undefined};
  }
  function fieldError(name: string) {
    return err && invalidField === name && <small className="error" role="alert" id={errorId}>{err}</small>;
  }
  function invalid(name: string, message: string) {
    setInvalidField(name);
    setErr(message);
  }

  const activeLevel = levels.includes(level) ? level : levels[0] || "";
  const pts = Number(cat?.points_by_level?.[activeLevel] || 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return invalid("title", "Activity title is required.");
    if (step === 2 && isBackfill && !file && !link.trim())
      return invalid("proof", "Attach proof or enter a verification link for this past activity.");
    if (step===2 && requestLeave && (!startDate || !endDate))
      {setStep(1);return invalid(!startDate ? "start_date" : "end_date", "Enter both activity dates for leave.");}
    if (startDate && endDate && endDate < startDate)
      return invalid("end_date", "End date must be on or after start date.");
    setInvalidField("");
    setErr("");
    if(step<3){setStep(step+1);return;}
    if(!cat)return setErr("Your institution needs to publish rules before you can add an activity.");
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("title", title.trim());
      fd.set("organization", organization.trim());
      fd.set("category_id", cat.id);
      fd.set("level", activeLevel);
      fd.set("hours", hours || "0");
      if (startDate) fd.set("start_date", startDate);
      if (endDate || startDate) fd.set("end_date", endDate || startDate);
      if (credentialId.trim()) fd.set("credential_id", credentialId.trim());
      if (link.trim()) fd.set("link", link.trim());
      fd.set("request_leave", String(requestLeave));
      if (requestLeave) fd.set("leave_type", leaveType);
      fd.set("is_backfill", String(isBackfill));
      if (file) fd.set("file", file);
      await api("/student/claims", "POST", fd);
      toast.success(file||link ? "Proof saved. Send your activity to your mentor from the Passport." : "Activity planned. Add proof after the event.");
      onSuccess();
      onClose();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Add activity" drawer close={onClose}>
      <form className="stack" ref={formRef} onSubmit={submit} onChange={() => {
        if (err) { setErr(""); setInvalidField(""); }
      }}>
        <p ref={stepHeading} tabIndex={-1}>Step {step} of 3 · {["Activity details","Evidence and leave","Review"][step-1]}</p>
        {step===1 && <>
        <label>
          Activity / Achievement title *
          <input
            required
            {...fieldProps("title")}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Smart India Hackathon Finals"
          />
            {fieldError("title")}
        </label>
        <label>
          Organizer / Issuer
          <input
            value={organization}
            onChange={(e) => setOrganization(e.target.value)}
            placeholder="e.g. Dept. of CSE, DSATM"
          />
        </label>
        <div className="form-grid">
          <label>
            Category
            <select
              value={cat?.id || ""}
              onChange={(e) => {
                const next = categories.find((c) => c.id === e.target.value);
                setCatId(e.target.value);
                if (next) {
                  setLevel(Object.keys(next.points_by_level)[0] || "");
                  setHours(String(next.min_hours || 6));
                }
              }}
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.verified_points || 0}/{c.cap} pts)
                </option>
              ))}
            </select>
          </label>
          <label>
            Level ({pts} pts)
            <select
              value={activeLevel}
              onChange={(e) => setLevel(e.target.value)}
            >
              {levels.map((l) => (
                <option key={l} value={l}>
                  {l} (+{cat?.points_by_level[l]} pts)
                </option>
              ))}
            </select>
          </label>
        </div>
        {cat && (
          <p className="badge liquid-glass">
            Remaining category cap: {cat.remaining_cap ?? cat.cap} pts · Min{" "}
            {cat.min_hours}h · Evidence: {cat.required_evidence}
          </p>
        )}
        <div className="form-grid">
          <label>
            Hours spent
            <input
              type="number"
              min={0}
              value={hours}
              onChange={(e) => setHours(e.target.value)}
            />
          </label>
          <label>
            Credential ID (optional)
            <input
              value={credentialId}
              onChange={(e) => setCredentialId(e.target.value)}
            />
          </label>
          <label>
            Start date {requestLeave ? "*" : ""}
            <input
              type="date"
              required={requestLeave}
              {...fieldProps("start_date")}
            value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
            {fieldError("start_date")}
          </label>
          <label>
            End date {requestLeave ? "*" : ""}
            <input
              type="date"
              required={requestLeave}
              {...fieldProps("end_date")}
            value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
            {fieldError("end_date")}
          </label>
        </div>
        </>}
        {step===2 && <><label>
          Verification link (optional)
          <input
            type="url"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="https://..."
          />
        </label>
        <label>
          Proof file (PDF, JPG or PNG — SHA-256 checked for duplicates)
          <input
            {...fieldProps("proof")}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
          />
          {file && <small>Selected proof · {file.name}</small>}
          {fieldError("proof")}
        </label>
        <label className="row">
          <input
            type="checkbox"
            checked={requestLeave}
            onChange={(e) => setRequestLeave(e.target.checked)}
          />
          Also submit a Leave / Event Request (reuses this proof)
        </label>
        {requestLeave && (
          <label>
            Leave event type
            <select
              value={leaveType}
              onChange={(e) => setLeaveType(e.target.value)}
            >
              {eventTypes.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        )}
        <label className="row">
          <input
            type="checkbox"
            checked={isBackfill}
            onChange={(e) => setIsBackfill(e.target.checked)}
          />
          Backfill a past semester achievement
        </label>
        </>}
        {step===3 && <section><h3>{title}</h3><p>{organization} · {cat?.name} · {activeLevel}</p><p>{startDate} {endDate} · {hours} hours</p><p>{file?.name || link || "Add proof after the event."}</p><p>{requestLeave ? "Request leave separately on this activity." : "No leave requested."}</p><strong>Estimate: {Math.min(pts,cat?.remaining_cap??cat?.cap??0)} points</strong></section>}
        {step>1 && <button type="button" onClick={()=>setStep(step-1)}>Back</button>}
        {err && !invalidField && (
          <p className="error" role="alert">
            {err}
          </p>
        )}
        <Button type="submit" disabled={busy || !cat}>
          {busy ? "Saving…" : step<3 ? "Continue" : "Save activity"}
        </Button>
      </form>
    </Modal>
  );
}

export function BackfillModal({
  categories,
  certificates,
  claims,
  onClose,
  onSuccess,
}: {
  categories: RuleCategory[];
  certificates: RecordItem[];
  claims: ClaimRecord[];
  onClose: () => void;
  onSuccess: () => void;
}) {
  const claimedIds = new Set(
    claims.filter((c) => c.status !== "rejected").map((c) => c.certificate_id),
  );
  const eligible = certificates.filter((c) => !claimedIds.has(c.id));
  const [selected, setSelected] = useState<string[]>(
    eligible.slice(0, 3).map((c) => c.id),
  );
  const [catId, setCatId] = useState(categories[0]?.id || "");
  const cat = categories.find((c) => c.id === catId) || categories[0];
  const levels = Object.keys(cat?.points_by_level || {});
  const [level, setLevel] = useState(levels[0] || "");
  const [hours, setHours] = useState(String(cat?.min_hours || 6));
  const [busy, setBusy] = useState(false);

  const activeLevel = levels.includes(level) ? level : levels[0] || "";

  return (
    <Modal title="Import past certificates for points" close={onClose}>
      {!eligible.length ? (
        <Empty>
          All certificates in your vault are already linked to Activity Claims.
        </Empty>
      ) : (
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!selected.length) return;
            setBusy(true);
            try {
              const res = await api<{ count: number }>(
                "/student/claims/import",
                "POST",
                {
                  certificate_ids: selected.join(","),
                  category_id: cat.id,
                  level: activeLevel,
                  hours: hours || "0",
                },
              );
              toast.success(
                `${res.count} past certificate${res.count === 1 ? "" : "s"} submitted for review`,
              );
              onSuccess();
              onClose();
            } catch (err) {
              toast.error(errorText(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <p className="muted">
            Select past vault certificates to backfill into your Activity
            Passport for mentor verification.
          </p>
          <div className="form-grid">
            <label>
              Category
              <select
                value={cat?.id || ""}
                onChange={(e) => {
                  const next = categories.find((c) => c.id === e.target.value);
                  setCatId(e.target.value);
                  if (next)
                    setLevel(Object.keys(next.points_by_level)[0] || "");
                }}
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Level
              <select
                value={activeLevel}
                onChange={(e) => setLevel(e.target.value)}
              >
                {levels.map((l) => (
                  <option key={l} value={l}>
                    {l} (+{cat?.points_by_level[l]} pts)
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Hours per activity
            <input
              type="number"
              min={0}
              value={hours}
              onChange={(e) => setHours(e.target.value)}
            />
          </label>
          <div className="stack" style={{ maxHeight: "220px", overflow: "auto", gap: "8px" }}>
            {eligible.map((c) => (
              <label key={c.id} className="row">
                <input
                  type="checkbox"
                  checked={selected.includes(c.id)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...selected, c.id]
                        : selected.filter((id) => id !== c.id),
                    )
                  }
                />
                <span>
                  {c.name} <small className="muted">· {c.organization}</small>
                </span>
              </label>
            ))}
          </div>
          <Button disabled={busy || !selected.length}>
            {busy ? "Importing…" : `Import ${selected.length} selected`}
          </Button>
        </form>
      )}
    </Modal>
  );
}

export function claimStatus(c:ClaimRecord) {
  if(c.status==="approved")return "Verified";
  if(c.status==="rejected")return "Sent back";
  if(c.status==="revoked")return "Verification revoked";
  if(c.intake_stage==="planned")return c.leave_status && c.leave_status!=="pending" ? "Leave decided" : "Planned";
  return c.intake_stage==="proof" ? "Proof added" : "Waiting for mentor";
}
function ClaimSteps({claim:c,reload}:{claim:ClaimRecord;reload:()=>void}) {
  const [file,setFile]=useState<File|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const state=claimStatus(c);
  const next=state==="Waiting for mentor"?"Your department mentor reviews the evidence next.":
    state==="Verified"?"Points are recorded. You can download your statement.":
    state==="Proof added"?"Check your evidence and send it to your mentor.":
    state==="Sent back"?"Read your mentor’s reason, then update the activity.":
    state==="Verification revoked"?"Read the reason for the reversal. Add updated proof to request another review.":
    "Add your supporting proof when the activity is complete.";
  async function save(proof:boolean){
    setBusy(true);setError("");
    try{
      const fd=new FormData();
      if(proof){if(!file)throw Error("Choose a proof file.");fd.set("file",file);}
      await api("/student/claims/"+c.id+(proof?"/proof":"/submit"),"POST",proof?fd:undefined);
      toast.success(proof?"Proof added":"Sent to your mentor"); reload();
    }catch(e){setError(errorText(e));}finally{setBusy(false);}
  }
  return <div className="stack">
    <p>{next}</p>
    <ol className="request-steps" aria-label="Activity stages">
      {["Planned",...(c.leave_request_id?["Leave decided"]:[]),"Proof added","Waiting for mentor",c.status==="rejected"?"Sent back":"Verified",...(c.status==="revoked"?["Verification revoked"]:[])].map(s=><li key={s} aria-current={state===s?"step":undefined}>{s}</li>)}
    </ol>
    {["Planned","Leave decided","Sent back","Verification revoked"].includes(state) && <form onSubmit={e=>{e.preventDefault();void save(true);}}>
      <label>Add supporting proof<input type="file" required accept=".jpg,.jpeg,.png,.pdf" onChange={e=>setFile(e.target.files?.[0]||null)} /></label>
      <Button disabled={busy}>Save proof</Button>
    </form>}
    {state==="Proof added" && <Button disabled={busy} onClick={()=>void save(false)}>Send to mentor</Button>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
export function ActivityPassport({ importOnly = false }: { importOnly?: boolean } = {}) {
  const { version, change } = useChange();
  const [claimOpen, setClaimOpen] = useState(false);
  const [backfillOpen, setBackfillOpen] = useState(false);
  const [editing, setEditing] = useState<ClaimRecord | null>(null);
  const [statusFilter, setStatusFilter] = useState("All");
  const [refreshTick, setRefreshTick] = useState(0);
  const reload = () => setRefreshTick((n) => n + 1);

  return (
    <Loader<PassportData> path="/student/passport" version={version + refreshTick}>
      {(passport) => (
        <Loader<Fields> path="/student/profile" version={version + refreshTick}>
          {(profile) => (
            <Loader<RecordItem[]>
              path="/student/certificates"
              version={version + refreshTick}
            >
              {(certs) => {
                const { summary, claims, ledger, ruleSet } = passport;
                if(!ruleSet && !claims.length)return <Empty>Your institution has not published rules for your batch. Contact your admin to assign them.</Empty>;
                if (importOnly) return <Panel>
                  <p>Select certificates from your vault and choose their activity category.</p>
                  <Button onClick={() => setBackfillOpen(true)}>Choose certificates</Button>
                  {backfillOpen && <BackfillModal categories={summary.categories} certificates={certs}
                    claims={claims} onClose={() => setBackfillOpen(false)} onSuccess={reload} />}
                </Panel>;
                const filtered = claims.filter(
                  (c) =>
                    statusFilter === "All" ||
                    c.status === statusFilter.toLowerCase(),
                );
                return (
                  <div className="stack">
                    <Panel>
                      <div className="row spread">
                        <div>
                          <small className="muted">
                            {ruleSet?.name} · {passport.student.student_type} ·{" "}
                            {profile.institute || "Unassigned institution"}
                          </small>
                          <h2>
                            {summary.verified_total} / {summary.total_required}{" "}
                            activity points
                          </h2>
                          <p>
                            {summary.eligible
                              ? "All graduation activity requirements met."
                              : `${summary.gap} points remaining to meet graduation requirement`}
                            {summary.pending_total > 0
                              ? ` · +${summary.pending_total} pts pending review`
                              : ""}
                          </p>
                        </div>
                        <div className="row">
                          <Button disabled={!ruleSet} onClick={() => setClaimOpen(true)}>
                            <PlusCircle size={15} /> Claim activity
                          </Button>
                          <Button onClick={() => setBackfillOpen(true)}>
                            Import past certs
                          </Button>
                          <Button
                            onClick={() =>
                              void downloadPassportStatement(passport, profile)
                            }
                          >
                            <Download size={15} /> Points Statement PDF
                          </Button>
                        </div>
                      </div>
                      <progress
                        aria-label="Verified activity points"
                        value={summary.verified_total}
                        max={Math.max(1, summary.total_required)}
                        style={{ marginTop: "14px" }}
                      />
                    </Panel>

                    <div className="role-grid">
                      {summary.groups.map((g) => (
                        <Panel key={g.name}>
                          <div className="row spread">
                            <strong>{g.name}</strong>
                            <span
                              className={
                                "badge liquid-glass " +
                                (g.met ? "approved" : "pending")
                              }
                            >
                              {g.met ? "Minimum met" : `${g.gap} pt gap`}
                            </span>
                          </div>
                          <div className="metric" style={{ fontSize: "var(--title)" }}>
                            {g.verified}
                            <small style={{ fontSize: "var(--help)" }}>
                              {" "}
                              / {g.minimum} min
                            </small>
                          </div>
                          <progress
                            aria-label={g.name + " group minimum"}
                            value={g.verified}
                            max={Math.max(1, g.minimum)}
                          />
                        </Panel>
                      ))}
                    </div>

                    <h3>Category caps & remaining headroom</h3>
                    <div className="certificate-grid">
                      {summary.categories.map((cat) => (
                        <Panel key={cat.id}>
                          <small className="badge liquid-glass">
                            {cat.group_name}
                          </small>
                          <h3 style={{ fontSize: "var(--section)" }}>{cat.name}</h3>
                          <p>
                            <strong className="metric" style={{ fontSize: "var(--title)" }}>
                              {cat.verified_points || 0}
                            </strong>{" "}
                            / {cat.cap} pts cap
                            {cat.pending_points
                              ? ` (+${cat.pending_points} pending)`
                              : ""}
                          </p>
                          <progress
                            aria-label={cat.name + " category points"}
                            value={cat.verified_points || 0}
                            max={Math.max(1, cat.cap)}
                          />
                          <small className="muted">
                            {cat.remaining_cap
                              ? `${cat.remaining_cap} pts available`
                              : "Cap reached"}{" "}
                            · Min {cat.min_hours}h
                          </small>
                        </Panel>
                      ))}
                    </div>

                    <div className="row spread">
                      <h3>Submitted claims ({claims.length})</h3>
                      <Chips
                        options={["All", "Approved", "Pending", "Rejected", "Revoked"]}
                        value={statusFilter}
                        set={setStatusFilter}
                      />
                    </div>

                    {!filtered.length ? (
                      <Empty>No claims match this filter.</Empty>
                    ) : (
                      <div className="queue-grid">
                        {filtered.map((cl) => (
                          <Panel key={cl.id} id={"claim-"+cl.id}>
                            <div className="row spread">
                              <h3 style={{ fontSize: "var(--section)" }}>{cl.title}</h3>
                              <span className={"badge liquid-glass " + cl.status}>
                                {claimStatus(cl)}
                              </span>
                            </div>
                            <p>
                              {cl.organization || "—"} · {cl.category_name} (
                              {cl.level})
                            </p>
                            <div className="row">
                              <TrustBadge
                                level={cl.trust_level}
                                verifier={cl.verifier}
                                revokedAt={cl.revoked_at}
                                revokeReason={cl.revoke_reason}
                              />
                              <span className="badge liquid-glass">
                                {cl.status === "approved"
                                  ? `+${cl.points_awarded} pts awarded`
                                  : `${cl.points_claimed} pts claimed`}
                              </span>
                              {cl.leave_request_id && (
                                <span className="badge liquid-glass">
                                  Leave · {cl.leave_status || "linked"}
                                </span>
                              )}
                              {cl.is_backfill && (
                                <span className="badge liquid-glass">
                                  Backfill
                                </span>
                              )}
                            </div>
                            <ClaimSteps claim={cl} reload={reload} />
                            {cl.flags?.length ? (
                              <p className="badge liquid-glass error">
                                <AlertTriangle size={13} />{" "}
                                {cl.flags.join(" · ")}
                              </p>
                            ) : null}
                            {cl.remark && <blockquote>{cl.remark}</blockquote>}
                            {cl.revoke_reason && (
                              <blockquote className="error">
                                Revoked: {cl.revoke_reason}
                              </blockquote>
                            )}
                            {cl.file_url && (
                              <Proof
                                r={{
                                  id: cl.id,
                                  file_url: cl.file_url,
                                  file_name: cl.file_name,
                                  file_type: cl.file_type,
                                }}
                                thumbnail
                              />
                            )}
                            <div className="row" style={{ marginTop: "8px" }}>
                              <Button onClick={() => setEditing(cl)}>
                                {cl.status === "approved" && (
                                  <Lock size={13} />
                                )}{" "}
                                Edit
                              </Button>
                            </div>
                          </Panel>
                        ))}
                      </div>
                    )}

                    <Panel>
                      <div className="row">
                        <History size={18} />
                        <h3 style={{ margin: 0 }}>Points ledger</h3>
                      </div>
                      {!ledger.length ? (
                        <p>Verified points entries and reversals appear here.</p>
                      ) : (
                        <div className="table-wrap">
                          <table>
                            <thead>
                              <tr>
                                <th>Date</th>
                                <th>Activity</th>
                                <th>Category</th>
                                <th>Points</th>
                                <th>Verifier</th>
                                <th>Reason</th>
                              </tr>
                            </thead>
                            <tbody>
                              {ledger.map((l) => (
                                <tr key={l.id}>
                                  <td>{l.created_at.slice(0, 10)}</td>
                                  <td>{l.claim_title}</td>
                                  <td>{l.category_name}</td>
                                  <td
                                    className={
                                      l.points_delta >= 0
                                        ? "approved"
                                        : "rejected"
                                    }
                                  >
                                    {l.points_delta >= 0
                                      ? `+${l.points_delta}`
                                      : l.points_delta}
                                  </td>
                                  <td>{l.verifier_name}</td>
                                  <td>{l.reason}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </Panel>

                    {claimOpen && (
                      <ClaimModal
                        categories={summary.categories}
                        onClose={() => setClaimOpen(false)}
                        onSuccess={reload}
                      />
                    )}
                    {backfillOpen && (
                      <BackfillModal
                        categories={summary.categories}
                        certificates={certs}
                        claims={claims}
                        onClose={() => setBackfillOpen(false)}
                        onSuccess={reload}
                      />
                    )}
                    {editing && (
                      <Modal
                        title="Edit activity claim"
                        close={() => setEditing(null)}
                      >
                        {editing.status === "approved" && (
                          <p className="badge liquid-glass error">
                            <Lock size={13} /> This claim is verified. Editing
                            reverses awarded points and returns it to mentor
                            review.
                          </p>
                        )}
                        <form
                          className="stack"
                          onSubmit={async (e) => {
                            e.preventDefault();
                            const fd = new FormData(e.currentTarget);
                            const ok = await change(
                              "/student/claims/" + editing.id,
                              "PUT",
                              {
                                title: String(fd.get("title") || ""),
                                organization: String(
                                  fd.get("organization") || "",
                                ),
                                hours: String(fd.get("hours") || "0"),
                              },
                              editing.status === "approved"
                                ? "Updated and returned to review"
                                : "Claim updated",
                            );
                            if (ok) {
                              setEditing(null);
                              reload();
                            }
                          }}
                        >
                          <label>
                            Title *
                            <input
                              name="title"
                              required
                              defaultValue={editing.title}
                            />
                          </label>
                          <label>
                            Organization
                            <input
                              name="organization"
                              defaultValue={editing.organization || ""}
                            />
                          </label>
                          <label>
                            Hours
                            <input
                              name="hours"
                              type="number"
                              min={0}
                              defaultValue={editing.hours}
                            />
                          </label>
                          <Button>Save changes</Button>
                        </form>
                      </Modal>
                    )}
                  </div>
                );
              }}
            </Loader>
          )}
        </Loader>
      )}
    </Loader>
  );
}

export function TeacherClaims() {
  const { version, change, busy } = useChange();
  const filters = useRef<HTMLDivElement>(null);
  function focusCurrentFilter() {
    requestAnimationFrame(() => filters.current?.querySelector<HTMLButtonElement>(".chips [aria-pressed=true]")?.focus());
  }
  const [status, setStatus] = useState("pending");
  const [selected,select]=useState<string[]>([]);
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [decide, setDecide] = useState<{
    claim: ClaimRecord;
    action: "approve" | "reject" | "revoke";
  } | null>(null);
  const [remark, setRemark] = useState("");

  return (
    <div className="stack">
      <div className="row spread" ref={filters}>
        <Chips
          options={["pending", "approved", "rejected", "revoked"]}
          labels={{pending:"Waiting for mentor",approved:"Verified",rejected:"Sent back",revoked:"Verification revoked"}}
          value={status}
          set={v=>{setStatus(v);select([]);}}
        />
        <button
          className="chip liquid-glass"
          aria-pressed={flaggedOnly}
          onClick={() => setFlaggedOnly(!flaggedOnly)}
        >
          <AlertTriangle size={13} /> Flagged only
        </button>
      </div>

      <Loader<ClaimRecord[]>
        path={"/teacher/claims?status=" + status}
        version={version}
      >
        {(rows) => {
          const list = flaggedOnly
            ? rows.filter((r) => (r.flags?.length || 0) > 0)
            : rows;
          if (!list.length)
            return (
              <Empty>
                {status === "pending"
                  ? "No activity claims awaiting review."
                  : `No ${status} claims yet.`}
              </Empty>
            );
          return (
            <div className="stack">
              {status==="pending" && <Button disabled={busy || !selected.length} onClick={async()=>{
                if(await change("/teacher/claims/bulk/verify","POST",{ids:selected.join(",")},"Selected claims verified")) {
                  select([]);
                  focusCurrentFilter();
                }
              }}>Verify selected ({selected.length})</Button>}
              {list.map((c) => (
                <Panel key={c.id} id={"claim-"+c.id} name={[c.title,c.student].filter(Boolean).join(" · ")}>
                  {c.status==="pending" && !c.flags?.length && <label><input type="checkbox" checked={selected.includes(c.id)} onChange={e=>select(e.target.checked?[...selected,c.id]:selected.filter(id=>id!==c.id))}/>Select for bulk verification<span className="sr-only"> · {c.title} · {c.student}</span></label>}
                  <div className="review-layout"><div><h3>Proof</h3>
                    {c.file_url && <Proof r={c} inline />}
                    {c.evidence_link && <a href={c.evidence_link} target="_blank" rel="noreferrer">Open evidence link</a>}
                    {!c.file_url && !c.evidence_link && <p>{c.is_backfill?"Imported vault certificate":"No proof attached"}</p>}
                  </div><div className="stack"><div className="row spread">
                    <h3>{c.title}</h3>
                    <span className={"badge liquid-glass " + c.status}>
                      {claimStatus(c)}
                    </span>
                  </div>
                  <p>
                    <strong>{c.student}</strong>
                    {c.usn ? ` (${c.usn})` : ""} · {c.organization || "—"}
                  </p>
                  <div className="row">
                    <span className="badge liquid-glass">
                      {c.category_name} · {c.level}
                    </span>
                    <span className="badge liquid-glass">
                      {c.status === "approved"
                        ? `+${c.points_awarded} pts`
                        : `+${c.points_claimed} pts`}
                    </span>
                    <TrustBadge
                      level={c.trust_level}
                      verifier={c.verifier}
                      revokedAt={c.revoked_at}
                      revokeReason={c.revoke_reason}
                    />
                    {c.leave_request_id && (
                      <span className="badge liquid-glass">
                        Includes leave ({c.leave_status || "pending"})
                      </span>
                    )}
                    {c.is_backfill && (
                      <span className="badge liquid-glass">Backfill</span>
                    )}
                  </div>
                  <p>Rule version {c.rule_version||1} · {c.hours} hours logged · {c.effective_hours} hours required · Category cap {c.category_cap}</p><p>{c.required_evidence}</p>
                  {c.flags?.length ? (
                    <p className="badge liquid-glass error">
                      <AlertTriangle size={13} /> {c.flags.join(" · ")}
                    </p>
                  ) : null}
                  {c.file_hash && (
                    <small className="muted">
                      SHA-256: {c.file_hash.slice(0, 16)}…
                    </small>
                  )}
                  {c.remark && <blockquote>{c.remark}</blockquote>}
                  {c.revoke_reason && (
                    <blockquote className="error">
                      Revoked: {c.revoke_reason}
                    </blockquote>
                  )}
                  <div className="row" style={{ marginTop: "8px" }}>
                    {c.status === "pending" && (
                      <>
                        <Button
                          disabled={busy}
                          onClick={() => {
                            setRemark("");
                            setDecide({ claim: c, action: "approve" });
                          }}
                        >
                          Verify<span className="sr-only"> {c.title} · {c.student}</span>
                        </Button>
                        <Button
                          disabled={busy}
                          onClick={() => {
                            setRemark("");
                            setDecide({ claim: c, action: "reject" });
                          }}
                        >
                          Send back<span className="sr-only"> {c.title} · {c.student}</span>
                        </Button>
                      </>
                    )}
                    {c.status === "approved" && (
                      <Button
                        disabled={busy}
                        onClick={() => {
                          setRemark("");
                          setDecide({ claim: c, action: "revoke" });
                        }}
                      >
                        <ShieldAlert size={14} /> Revoke verification<span className="sr-only"> for {c.title} · {c.student}</span>
                      </Button>
                    )}
                  </div></div></div>
                </Panel>
              ))}
            </div>
          );
        }}
      </Loader>

      {decide && (
        <Modal
          title={
            decide.action === "approve"
              ? "Verify & award points"
              : decide.action === "reject"
                ? "Send back claim"
                : "Revoke verified claim"
          }
          close={() => setDecide(null)}
        >
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await change(
                "/teacher/claims/" + decide.claim.id + "/" + decide.action,
                "POST",
                { remark: remark.trim() },
                decide.action === "approve"
                  ? "Claim verified and points awarded"
                  : decide.action === "reject"
                    ? "Claim rejected"
                    : "Verification revoked and points reversed",
              );
              if (ok) {
                setDecide(null);
                select(ids => ids.filter(id => id !== decide.claim.id));
                focusCurrentFilter();
              }
            }}
          >
            <p>
              <strong>{decide.claim.title}</strong> · {decide.claim.student}
            </p>
            <label>
              {decide.action === "approve"
                ? "Optional verification note"
                : "Reason required"}
              <textarea
                required={decide.action !== "approve"}
                value={remark}
                onChange={(e) => setRemark(e.target.value)}
              />
            </label>
            <Button
              disabled={
                busy || (decide.action !== "approve" && !remark.trim())
              }
            >
              Confirm
            </Button>
          </form>
        </Modal>
      )}
    </div>
  );
}

export function RulesEngine() {
  const [version,bump]=useState(0);
  const [editing,edit]=useState<RuleSet | "new" | null>(null);
  return (
    <div className="stack">
      <Panel>
        <div className="row spread">
          <div>
            <div className="row">
              <Scale size={18} />
              <h3 style={{ margin: 0 }}>Graduation Rules Engine</h3>
            </div>
            <p>
              Configure total point targets, category caps, and minimum hours
              without a code release.
            </p>
          </div>
          <div className="row">
            <Button
              onClick={() =>
                void download(
                  "/admin/export/accreditation/csv",
                  "certrack-accreditation.csv",
                )
              }
            >
              <Download size={14} /> Accreditation CSV
            </Button>
            <Button
              onClick={() =>
                void download(
                  "/admin/export/accreditation/pdf",
                  "certrack-accreditation.pdf",
                )
              }
            >
              <Download size={14} /> Accreditation PDF
            </Button>
          </div>
        </div>
      </Panel>

      <Loader<RuleSet[]> path="/admin/rules" version={version}>
        {sets=><><Button onClick={()=>edit("new")}>Create rule set</Button>
          {sets.map(rs=><Panel key={rs.id}><h3>{rs.name}</h3><p>{rs.institution} · {rs.admission_batch} · {rs.student_type} · Version {rs.version||1}</p>
          <p>{rs.total_required} required points · {rs.categories?.length||0} categories</p><Button onClick={()=>edit(rs)}>Edit and preview</Button></Panel>)}</>}
      </Loader>
      {editing && <RuleEditor rule={editing==="new"?undefined:editing} close={()=>edit(null)} saved={()=>{bump(v=>v+1);toast.success("Rules published");}}/>}
    </div>
  );
}

export function QuickGapWidget({
  passport,
  onClaim,
}: {
  passport: PassportData;
  onClaim: () => void;
}) {
  const gapCats = passport.summary.categories.filter(
    (c) => (c.remaining_cap ?? c.cap) > 0,
  );
  return (
    <Panel>
      <div className="row spread">
        <div>
          <small className="muted">
            <Sparkles size={13} /> Graduation tracker ·{" "}
            {passport.ruleSet?.name}
          </small>
          <h3 style={{ margin: "4px 0" }}>
            {passport.summary.verified_total} of{" "}
            {passport.summary.total_required} points verified
          </h3>
          <p>
            {passport.summary.eligible
              ? "You are on track — all category minimums and total points are complete."
              : `${passport.summary.gap} pts gap remaining · ${gapCats
                  .slice(0, 2)
                  .map((c) => `${c.name} (${c.remaining_cap} pts open)`)
                  .join(" · ")}`}
          </p>
        </div>
        <Button onClick={onClaim}>
          <PlusCircle size={15} /> Claim activity
        </Button>
      </div>
      <progress
        aria-label="Verified activity points"
        value={passport.summary.verified_total}
        max={Math.max(1, passport.summary.total_required)}
        style={{ marginTop: "12px" }}
      />
    </Panel>
  );
}
