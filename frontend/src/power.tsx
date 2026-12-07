import { useState, type ReactNode } from "react";
import {
  Editor,
  Loader,
  Panel,
  Empty,
  Button,
  RequestCard,
  useChange,
  label,
} from "./ui";
import { api, errorText, type RecordItem, type Fields } from "./data";
import { toast } from "sonner";
import { Modal } from "./workflow";
import { Pager, download, type Page } from "./convenience";
import {
  downloadPassportStatement,
  TrustBadge,
  type PassportData,
} from "./passport";
export function Listing<T>({
  path,
  children,
  version = 0,
  filters = {},
  grid,
}: {
  path: string;
  children: (r: T) => ReactNode;
  version?: number;
  filters?: Fields;
  grid?: string;
}) {
  const [q, search] = useState(""),
    [page, go] = useState(1);
  return (
    <div className="stack">
      <input
        aria-label="Search list"
        placeholder="Search"
        value={q}
        onChange={(e) => {
          search(e.target.value);
          go(1);
        }}
      />
      <Loader<Page<T>>
        version={version}
        path={
          path +
          "?" +
          new URLSearchParams({ ...filters, q, page: String(page) })
        }
      >
        {(d) => (
          <>
            {d.rows.length ? (
              grid ? (
                <div className={grid}>{d.rows.map(children)}</div>
              ) : (
                d.rows.map(children)
              )
            ) : (
              <Empty>No matching records.</Empty>
            )}
            <Pager total={d.total} page={page} set={go} />
          </>
        )}
      </Loader>
    </div>
  );
}
export function Calendar() {
  const [month, set] = useState(new Date().toISOString().slice(0, 7)),
    [day, pick] = useState("");
  const n = new Date(+month.slice(0, 4), +month.slice(5), 0).getDate(),
    start = new Date(month + "-01T12:00:00").getDay();
  return (
    <div className="stack">
      <label>
        Month
        <input
          type="month"
          required
          value={month}
          onChange={(e) => {
            if (e.target.value) {
              set(e.target.value);
              pick("");
            }
          }}
        />
      </label>
      <Loader<Page<{ day: string; names: string; count: number }>>
        path={"/teacher/calendar?limit=31&month=" + month}
      >
        {(d) => (
          <Panel>
            <div className="calendar">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((k) => (
                <small key={k}>{k}</small>
              ))}
              {Array.from({ length: start }, (_, i) => (
                <span key={"pad" + i} />
              ))}
              {Array.from({ length: n }, (_, i) => {
                const date = month + "-" + String(i + 1).padStart(2, "0"),
                  r = d.rows.find((r) => r.day === date);
                return (
                  <button
                    className="liquid-glass"
                    title={r?.names || "No approved leaves"}
                    aria-label={date + " · " + (r?.count || 0) + " on leave"}
                    aria-pressed={day === date}
                    key={date}
                    onClick={() => pick(date)}
                  >
                    {i + 1}
                    <small>{r?.count || " "}</small>
                  </button>
                );
              })}
            </div>
            <p aria-live="polite">
              {day
                ? d.rows.find((r) => r.day === day)?.names ||
                  "No approved leaves on this day."
                : !d.total
                  ? "No approved leaves this month."
                  : ""}
            </p>
          </Panel>
        )}
      </Loader>
    </div>
  );
}
export function StudentDetail({
  id,
  close,
}: {
  id: string;
  close: () => void;
}) {
  const [page, go] = useState(1),
    [q, search] = useState("");
  return (
    <Modal close={close} title="Student record" drawer>
      <input
        placeholder="Search records"
        aria-label="Search records"
        value={q}
        onChange={(e) => {
          search(e.target.value);
          go(1);
        }}
      />
      <Loader<{
        profile: Fields;
        certificates: Page<RecordItem>;
        requests: Page<RecordItem>;
        passport?: PassportData["summary"];
      }>
        path={
          "/teacher/students/" +
          id +
          "?" +
          new URLSearchParams({ q, page: String(page) })
        }
      >
        {(d) => (
          <div className="stack">
            <div className="row spread">
              <h3>{d.profile.name}</h3>
              <Button
                onClick={() =>
                  void downloadPassportStatement(
                    {
                      ruleSet: {
                        id: "1",
                        institution: d.profile.institute || "DSATM",
                        name: "AICTE Activity Points",
                        admission_batch: d.profile.admission_batch || "2023",
                        student_type: "Regular",
                        total_required: d.passport?.total_required || 100,
                        group_minimums: {},
                      },
                      student: {
                        admission_batch: d.profile.admission_batch || "2023",
                        student_type: d.profile.student_type || "Regular",
                        statement_code: d.profile.statement_code || id,
                      },
                      claims: [],
                      ledger: [],
                      summary: d.passport || {
                        categories: [],
                        groups: [],
                        verified_total: 0,
                        pending_total: 0,
                        total_required: 100,
                        gap: 100,
                        eligible: false,
                      },
                    },
                    d.profile,
                    "/teacher/students/" + id + "/passport.pdf",
                  )
                }
              >
                Points Statement PDF
              </Button>
            </div>
            {d.passport && (
              <Panel>
                <strong>
                  Activity Points: {d.passport.verified_total} /{" "}
                  {d.passport.total_required}
                </strong>
                <progress
                  aria-label="Student activity points"
                  value={d.passport.verified_total}
                  max={Math.max(1, d.passport.total_required)}
                  style={{ marginTop: "8px" }}
                />
              </Panel>
            )}
            {Object.entries(d.profile)
              .filter(([k, v]) => k !== "name" && v)
              .map(([k, v]) => (
                <p key={k}>
                  {label(k)} · {v}
                </p>
              ))}
            <h3>Certificates</h3>
            {d.certificates.rows.map((c) => (
              <div key={c.id} className="row spread">
                <span>
                  {c.name} · {c.organization}
                </span>
                <TrustBadge level={c.trust_level} verifier={c.verifier} />
              </div>
            ))}
            {!d.certificates.total && <p>No certificates yet.</p>}
            <h3>Request history</h3>
            {d.requests.rows.map((r) => (
              <RequestCard key={r.id} r={r} />
            ))}
            {!d.requests.total && <p>No requests yet.</p>}
            <Pager
              page={page}
              set={go}
              total={Math.max(d.requests.total, d.certificates.total)}
            />
          </div>
        )}
      </Loader>
    </Modal>
  );
}
export function Audit() {
  const [filters, set] = useState<Fields>({ actor: "", action: "", date: "" });
  return (
    <div className="stack">
      <div className="form-grid">
        {Object.entries(filters).map(([k, v]) => (
          <label key={k}>
            {label(k)}
            <input
              value={v}
              type={k === "date" ? "date" : "text"}
              onChange={(e) => set({ ...filters, [k]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <Listing<Fields>
        key={JSON.stringify(filters)}
        path="/admin/audit"
        filters={filters}
      >
        {(r) => (
          <Panel key={r.id}>
            <strong>
              {r.action} · {r.entity}
            </strong>
            <p>
              {r.actor || "System"} · {new Date(r.created_at).toLocaleString()}
            </p>
          </Panel>
        )}
      </Listing>
    </div>
  );
}
export function Deleted() {
  const { change, version, busy } = useChange();
  return (
    <Listing<Fields> path="/admin/deleted" version={version}>
      {(r) => (
        <Panel key={r.id}>
          <div className="row spread">
            <span>
              {r.name} · {r.kind}
            </span>
            <Button
              disabled={busy}
              onClick={() =>
                void change(
                  "/admin/" + r.kind + "s/" + r.id + "/restore",
                  "POST",
                  undefined,
                  "Record restored",
                )
              }
            >
              Restore
            </Button>
          </div>
        </Panel>
      )}
    </Listing>
  );
}
export function ExportButtons({
  kind,
  filters = {},
}: {
  kind: string;
  filters?: Fields;
}) {
  return (
    <div className="row">
      {["csv", "pdf"].map((f) => (
        <Button
          key={f}
          onClick={() =>
            void download(
              "/admin/export/" +
                kind +
                "/" +
                f +
                "?" +
                new URLSearchParams(filters),
              "certrack-" + kind + "." + f,
            )
          }
        >
          Export {f.toUpperCase()}
        </Button>
      ))}
    </div>
  );
}
export function ImportStudents() {
  const [file, set] = useState<File>(),
    [rows, preview] = useState<Fields[]>(),
    [busy, wait] = useState(false);
  const [q, search] = useState(""),
    [page, go] = useState(1),
    [total, count] = useState(0),
    [invalid, errors] = useState(0);
  async function run(confirm: boolean, p = 1) {
    if (!file) return;
    wait(true);
    const fd = new FormData();
    fd.append("file", file);
    try {
      if (confirm) {
        const d = await api<{ count: number }>(
          "/admin/import/confirm",
          "POST",
          fd,
        );
        toast.success(d.count + " students imported");
        preview(undefined);
      } else {
        const d = await api<Page<Fields> & { invalid: number }>(
          "/admin/import/preview?" +
            new URLSearchParams({ q, page: String(p) }),
          "POST",
          fd,
        );
        preview(d.rows);
        count(d.total);
        go(d.page);
        errors(d.invalid);
      }
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      wait(false);
    }
  }
  return (
    <Panel>
      <h3>Import students</h3>
      <p>CSV columns · name, email, institute, department</p>
      <label>
        CSV file
        <input
          type="file"
          accept=".csv"
          onChange={(e) => {
            set(e.target.files?.[0]);
            preview(undefined);
          }}
        />
      </label>
      <label>
        Search preview
        <input
          value={q}
          onChange={(e) => search(e.target.value)}
          placeholder="Name or email"
        />
      </label>
      <Button disabled={!file || busy} onClick={() => void run(false)}>
        Preview import
      </Button>
      {rows && (
        <>
          <p>{invalid} rows with errors</p>
          <Pager page={page} total={total} set={(p) => void run(false, p)} />
          <div className="table-wrap">
            <table>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td>{r.name}</td>
                    <td>{r.email}</td>
                    <td>{r.error || "Ready"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button disabled={busy || invalid > 0} onClick={() => void run(true)}>
            Confirm import
          </Button>
        </>
      )}
    </Panel>
  );
}
export function ManageUser({
  u,
  refresh,
}: {
  u: RecordItem;
  refresh: () => void;
}) {
  const [open, set] = useState(false),
    [action, select] = useState("reset"),
    [studentType,setStudentType]=useState("Regular"),
    [value, update] = useState(""),
    [busy, wait] = useState(false);
  return (
    <>
      <Button onClick={() => set(true)}>Manage {u.name}</Button>
      {open && (
        <Modal close={() => set(false)} title={u.name || "Manage user"}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              wait(true);
              try {
                await api("/admin/users/" + u.id, "PUT", {
                  action,
                  ...(action==="cohort"?{admission_batch:value,student_type:studentType}:{}),
                  value: action === "hod" ? String(!u.is_hod) : value,
                });
                refresh();
                set(false);
                toast.success("User updated");
              } catch (e) {
                toast.error(errorText(e));
              } finally {
                wait(false);
              }
            }}
          >
            <label>
              Action
              <select value={action} onChange={(e) => select(e.target.value)}>
                <option value="reset">Send password reset</option>
                <option value={u.is_active ? "deactivate" : "reactivate"}>
                  {u.is_active ? "Deactivate" : "Reactivate"}
                </option>
                {u.role !== "admin" && (
                  <><option value="institute">Change institute</option><option value="department">Assign department</option></>
                )}
                {u.role==="student" && <option value="cohort">Assign activity points cohort</option>}
                {u.role === "teacher" && (
                  <option value="hod">
                    {u.is_hod ? "Remove HOD" : "Set as HOD"}
                  </option>
                )}
              </select>
            </label>
            {action==="cohort" && <><label>Admission batch<input required value={value} onChange={e=>update(e.target.value)}/></label><label>Student type<select value={studentType} onChange={e=>setStudentType(e.target.value)}><option>Regular</option><option>Lateral Entry</option></select></label></>}
            {(action === "institute" || action === "department") && (
              <label>
                {action === "department" ? "Department" : "Institute name"}
                <input
                  required
                  value={value}
                  onChange={(e) => update(e.target.value)}
                />
              </label>
            )}
            <button disabled={busy} className="liquid-glass">
              Confirm change
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
export function InstituteSettings({ r }: { r: RecordItem }) {
  const { change, busy } = useChange();
  return (
    <details>
      <summary>Event types and leave limit</summary>
      <Editor
        fields={[
          { key: "day_limit", type: "number", required: true },
          { key: "event_types", required: true },
        ]}
        initial={{
          day_limit: String(r.day_limit ?? 10),
          event_types: (r.event_types || []).join(", "),
        }}
        submit="Save settings"
        busy={busy}
        onSave={(b) =>
          change("/admin/institutes/" + r.id, "PUT", b, "Settings saved")
        }
      />
    </details>
  );
}
