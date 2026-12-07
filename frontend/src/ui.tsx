import { Inbox, CalendarDays, UploadCloud, Clock, CheckCircle, XCircle } from "lucide-react";
import { useOffline } from "./session-ui";
import { TagInput } from "./convenience";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from "react";
import { Proof } from "./workflow";
import { toast } from "sonner";
import { api, errorText, type Fields, type RecordItem } from "./data";
export function Panel({ children, id, name }: { children: ReactNode; id?: string; name?: string }) {
  return <section id={id} aria-label={name} ref={el=>{if(el && id && location.hash==="#"+id) el.scrollIntoView({block:"start"});}} className="panel liquid-glass">{children}</section>;
}
export function Empty({ children }: { children: ReactNode }) {
  return (
    <Panel>
      <div className="empty-state">
        <Inbox />
        <div>{children}</div>
      </div>
    </Panel>
  );
}
export function Button({
  children,
  onClick,
  disabled = false,
  type,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  return (
    <button className="liquid-glass" type={type} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}
export function label(key: string) {
  return (
    (
      {
        cgpa: "CGPA",
        linkedin: "LinkedIn",
        github: "GitHub",
        credential_id: "Credential ID",
        employee_id: "Employee ID",
        date_of_birth: "Date of birth",
        proof: "Proof attachment",
      } as Fields
    )[key] || key[0].toUpperCase() + key.slice(1).replaceAll("_", " ")
  );
}
export function Loader<T>({
  path,
  version = 0,
  children,
}: {
  path: string;
  version?: number;
  children: (value: T) => ReactNode;
}) {
  const [result, set] = useState<{ key: string; data?: T; error?: string }>({
      key: "",
    }),
    [attempt, retry] = useState(0);
  const key = [path, version, attempt].join("|");
  useEffect(() => {
    let live = true;
    api<T>(path)
      .then((data) => {
        if (live) set({ key, data });
      })
      .catch((e) => {
        if (live) set({ key, error: errorText(e) });
      });
    return () => {
      live = false;
    };
  }, [path, key]);
  if (result.key !== key)
    return <div role="status" aria-label="Loading" className="skeleton" />;
  if (result.error)
    return (
      <Panel>
        <h2>Unable to load this record</h2>
        <p className="error" role="alert">
          {result.error}
        </p>
        <Button onClick={() => retry((a) => a + 1)}>Try again</Button>
      </Panel>
    );
  return <>{children(result.data!)}</>;
}
export function useChange() {
  const [version, refresh] = useState(0),
    [busy, setBusy] = useState(false);
  async function change(
    path: string,
    method: string,
    body: Fields | FormData | undefined,
    message: string,
  ) {
    setBusy(true);
    try {
      await api(path, method, body);
      if (method === "DELETE" && /certificates|institutes/.test(path))
        toast.success(message, {
          duration: 8000,
          action: {
            label: "Undo",
            onClick: () => {
              void change(
                path + "/restore",
                "POST",
                undefined,
                "Record restored",
              );
            },
          },
        });
      else toast.success(message);
      refresh((n) => n + 1);
      return true;
    } catch (e) {
      toast.error(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { version, busy, change };
}
export type FormSpec = {
  key: string;
  type?: string;
  required?: boolean;
  options?: string[];
};
function FileDrop({ name, errorId }: { name: string; errorId?: string }) {
  const input = useRef<HTMLInputElement>(null),
    [file, setFile] = useState<File>(),
    [url, setUrl] = useState("");
  useEffect(() => {
    if (!file) {
      setUrl("");
      return;
    }
    const url = URL.createObjectURL(file);
    setUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <span
      className="dropzone"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (input.current && e.dataTransfer.files.length) {
          input.current.files = e.dataTransfer.files;
          setFile(input.current.files[0]);
        }
      }}
    >
      <UploadCloud size={20} /> Drop a file or browse
      <input
        ref={input}
        aria-invalid={errorId ? true : undefined}
        aria-describedby={errorId}
        type="file"
        name={name}
        accept={
          name === "thumbnail" ? ".jpg,.jpeg,.png" : ".pdf,.jpg,.jpeg,.png"
        }
        onChange={(e) => setFile(e.target.files?.[0])}
      />
      {file && <small>{file.name}</small>}
      {file?.type.startsWith("image/") && url && (
        <img className="file-preview" src={url} alt="Selected attachment" />
      )}
      {file?.type === "application/pdf" && url && (
        <a href={url} target="_blank" rel="noreferrer">
          Preview PDF ↗
        </a>
      )}
    </span>
  );
}
export function Editor({
  fields,
  initial = {},
  submit,
  title,
  busy = false,
  onSave,
  balance,
}: {
  fields: FormSpec[];
  initial?: Fields;
  submit: string;
  title?: string;
  busy?: boolean;
  balance?: { used: number; day_limit: number };
  onSave: (v: Fields, data: FormData) => Promise<boolean>;
}) {
  const offline = useOffline();
  const errorId = useId();
  const needsReview = fields.length > 5;
  const [review, setReview] = useState<Fields | null>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (review) reviewHeading.current?.focus();
  }, [review]);
  const [error, setError] = useState(""),
    [errorField, setErrorField] = useState(""),
    [days, setDays] = useState(0),
    [resetKey, reset] = useState(0);
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const values = Object.fromEntries(
      [...new FormData(form)].map(([k, v]) => [
        k,
        typeof v === "string" ? v.trim() : v.name,
      ]),
    ) as Fields;
    function invalid(key: string, message: string) {
      setErrorField(key);
      setError(message);
      const control = form.elements.namedItem(key);
      if (control instanceof HTMLElement) control.focus();
    }
    const missing = fields.find(f => f.required && !values[f.key]);
    if (missing) {
      invalid(missing.key, "Complete the required fields.");
      return;
    }
    if (values.start_date && values.end_date && values.end_date < values.start_date) {
      invalid("end_date", "End date must be on or after start date.");
      return;
    }
    if (values.link && !/^https?:\/\//i.test(values.link)) {
      invalid("link", "Enter an http or https certificate link.");
      return;
    }
    setError("");
    const data = new FormData();
    for (const [k, v] of Object.entries(values)) data.set(k, v);
    for (const [key, v] of new FormData(form))
      if (v instanceof File && v.name) {
        if (
          v.size > 5242880 ||
          !["application/pdf", "image/png", "image/jpeg"].includes(v.type)
        ) {
          invalid(key, "Choose a PDF, JPG or PNG under 5 MB.");
          return;
        }
        data.set(key === "thumbnail" ? "thumbnail" : "file", v);
      }
    if (needsReview && !review) {
      setReview(values);
      return;
    }
    if (await onSave(values, data)) {
      setReview(null);
      form.reset();
      reset((k) => k + 1);
      setDays(0);
    }
  }
  return (
    <Panel>
      {title && <h3>{title}</h3>}
      <form
        className="form-grid"
        onSubmit={send}
        onChange={(e) => {
          if (e.target instanceof HTMLElement && e.target.getAttribute("name") === errorField) setError("");
          if (balance) {
            const data = new FormData(e.currentTarget);
            setDays(
              1 +
                (Date.parse(String(data.get("end_date"))) -
                  Date.parse(String(data.get("start_date")))) /
                  86400000,
            );
          }
        }}
      >
        <fieldset disabled={offline} className="contents">
          {needsReview && !review && <p>Step 1 of 2 · Enter details</p>}
          <div className="editor-fields" hidden={!!review}>
          {fields.map(({ key, type = "text", required, options }) => {
            const description = error && errorField === key ? errorId : undefined;
            const validity = {"aria-invalid": description ? true : undefined, "aria-describedby": description};
            return (
            <label key={key}>
              {label(key)}
              {required ? " *" : ""}
              {options ? (
                <select {...validity} name={key} defaultValue={initial[key]}>
                  {options.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              ) : type === "file" ? (
                <FileDrop key={resetKey} name={key} errorId={description} />
              ) : type === "tags" ? (
                <TagInput key={resetKey} name={key} />
              ) : type === "textarea" ? (
                <textarea {...validity} name={key} defaultValue={initial[key]} />
              ) : (
                <input
                  {...validity}
                  type={type}
                  accept={
                    type === "file"
                      ? key === "thumbnail"
                        ? ".jpg,.jpeg,.png"
                        : ".pdf,.jpg,.jpeg,.png"
                      : undefined
                  }
                  name={key}
                  required={required}
                  defaultValue={
                    type === "file" ? undefined : initial[key] || ""
                  }
                />
              )}
              {error && errorField === key && <small id={errorId} className="error" role="alert">{error}</small>}
            </label>
          );})}
          </div>
          {review && <section className="review-summary">
            <h3 ref={reviewHeading} tabIndex={-1}>Step 2 of 2 · Review details</h3>
            <dl>{fields.filter(f => review[f.key]).map(f =>
              <div key={f.key}><dt>{label(f.key)}</dt><dd>{review[f.key]}</dd></div>
            )}</dl>
          </section>}
          {balance && Number.isFinite(days) && days > 0 && (
            <p aria-live="polite">
              {days} {days === 1 ? "day" : "days"} requested
            </p>
          )}
          {balance && days + balance.used > balance.day_limit && (
            <p>This request would exceed your yearly limit.</p>
          )}
          {error && !errorField && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {review && <button type="button" disabled={busy} onClick={() => {
            setReview(null);
            requestAnimationFrame(() => reviewButton.current?.focus());
          }}>Back to details</button>}
          <button ref={reviewButton} className="liquid-glass" type="submit" disabled={busy || offline}>
            {needsReview && !review ? "Review details" : submit}
          </button>
        </fieldset>
      </form>
    </Panel>
  );
}
export function Chips({
  options,
  value,
  set,
  labels,
}: {
  options: string[];
  labels?: Record<string, string>;
  value: string;
  set: (v: string) => void;
}) {
  return (
    <div className="chips">
      {options.map((o) => (
        <button
          key={o}
          className="chip liquid-glass"
          aria-pressed={o === value}
          onClick={() => set(o)}
        >
          {labels?.[o] ?? o}
        </button>
      ))}
    </div>
  );
}
export function RequestCard({
  r,
  children,
}: {
  r: RecordItem;
  children?: ReactNode;
}) {
  return (
    <Panel id={"request-"+r.id}>
      <div className="row spread">
        <h3>{r.event_name}</h3>
        <span className={"badge liquid-glass " + r.status}>{r.status==="pending"?<><Clock size={14}/>Waiting for teacher review</>:r.status==="approved"?<><CheckCircle size={14}/>Leave approved</>:r.status==="rejected"?<><XCircle size={14}/>Declined · read the teacher’s reason</>:r.status==="withdrawn"?<><XCircle size={14}/>Withdrawn by student</>:r.status}</span>
      </div>
      <div className="row">
        {r.student && (
          <>
            <span className="avatar">
              {r.student
                .split(" ")
                .map((s) => s[0])
                .slice(0, 2)
                .join("")}
            </span>
            {r.student}
          </>
        )}
        <span className="badge liquid-glass">{r.type}</span>
      </div>
      <p>
        <CalendarDays size={15} /> {r.start_date?.slice(0, 10)} —{" "}
        {r.end_date?.slice(0, 10)} ·{" "}
        {(() => {
          const days =
            1 +
            (Date.parse(r.end_date || "") - Date.parse(r.start_date || "")) /
              86400000;
          return `${days} ${days === 1 ? "day" : "days"}`;
        })()}
      </p>
      {r.file_url && <Proof r={r} thumbnail />}{" "}
      {r.activity_status && <p>{r.activity_status==="approved" ? "Verified activity · "+r.activity_points+" points" : r.activity_status==="rejected"?"Activity sent back":r.activity_status==="revoked"?"Activity verification revoked":"Activity points awaiting verification"}</p>}
      {r.remark && <blockquote>{r.remark}</blockquote>}
      {r.flags?.length ? (
        <p className="badge liquid-glass">Flagged · {r.flags.join(", ")}</p>
      ) : null}
      {r.balance_warning && <p>Request exceeds the yearly day limit.</p>}
      {!r.file_url && r.proof && <p>Proof · {r.proof}</p>}
      {r.notes && <p className="summary">{r.notes}</p>}
      {r.decided_at && (
        <p>
          Decided {new Date(r.decided_at).toLocaleDateString()} by{" "}
          {r.approver || "former teacher"}
        </p>
      )}
      <ol className="request-steps">
        {["Submitted", "Reviewed", "Notified"].map((step, i) => (
          <li
            key={step}
            className={
              i === 0 ||
              (i === 1 && ["approved", "rejected"].includes(r.status || "")) ||
              (i === 2 && r.mail_sent)
                ? "done"
                : ""
            }
          >
            {step}
          </li>
        ))}
      </ol>
      {children && <div className="row mt-4">{children}</div>}
    </Panel>
  );
}
export function Table({
  rows,
  columns,
  onRow,
  action,
}: {
  rows: RecordItem[];
  columns: (keyof RecordItem)[];
  action?: (row: RecordItem) => ReactNode;
  onRow?: (id: string) => void;
}) {
  const [query, setQuery] = useState(""),
    visible = rows.filter((row) =>
      columns.some((c) =>
        String(row[c] ?? "")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      ),
    );
  if (!rows.length) return <Empty>No users in this list yet.</Empty>;
  return (
    <Panel>
      <input
        aria-label="Search table"
        placeholder="Search records"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {!visible.length && <p>No matching records.</p>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c}>{label(c)}</th>
              ))}
              {action && <th>Action</th>}
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.id}>
                {columns.map((c) => (
                  <td key={c}>
                    {onRow && c === "name" ? (
                      <Button onClick={() => onRow(r.id)}>{r.name}</Button>
                    ) : (
                      String(r[c] ?? "—")
                    )}
                  </td>
                ))}
                {action && <td>{action(r)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
