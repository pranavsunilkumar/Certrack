import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, session, errorText, type Fields } from "./data";
import { toast } from "sonner";
import { Button, Panel } from "./ui";
export type Page<T> = { rows: T[]; total: number; page: number; limit: number };
type Notice = {
  id: string;
  title: string;
  body: string;
  link: string;
  read_at?: string;
};
export function Pager({
  page,
  set,
  total,
  limit = 20,
}: {
  page: number;
  set: (n: number) => void;
  total: number;
  limit?: number;
}) {
  return total > limit ? (
    <div className="row">
      <Button disabled={page <= 1} onClick={() => set(page - 1)}>
        Previous
      </Button>
      <span>
        {page} / {Math.ceil(total / limit)}
      </span>
      <Button disabled={page * limit >= total} onClick={() => set(page + 1)}>
        Next
      </Button>
    </div>
  ) : null;
}
export function Bell({ full = false }: { full?: boolean }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const [tick, bump] = useState(0),
    [open, set] = useState(false),
    [q, search] = useState(""),
    [page, go] = useState(1),
    [data, load] = useState<(Page<Notice> & { unread: number }) | null>(null),
    [error, err] = useState("");
  useEffect(() => {
    const t = setInterval(() => bump((n) => n + 1), 30000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    let live = true;
    api<Page<Notice> & { unread: number }>(
      "/notifications?" +
        new URLSearchParams({
          q,
          page: String(page),
          limit: full ? "20" : "10",
        }),
    )
      .then((d) => {
        if (live) {
          load(d);
          err("");
        }
      })
      .catch((e) => {
        if (live) err(errorText(e));
      });
    return () => {
      live = false;
    };
  }, [tick, q, page, full]);
  const contents = (
    <>
      {full && (
        <input
          aria-label="Search notifications"
          placeholder="Search notifications"
          value={q}
          onChange={(e) => {
            search(e.target.value);
            go(1);
          }}
        />
      )}
      {error ? (
        <div><p role="alert">{error}</p><Button onClick={() => bump(n => n + 1)}>Try again</Button></div>
      ) : !data ? (
        <div className="skeleton" role="status" aria-label="Loading notifications" />
      ) : (
        <>
          {data.rows.map((r) => (
            <p key={r.id}>
              <Link to={r.link} onClick={() => set(false)}>
                <strong>{r.title}</strong>
                <br />
                {r.body}
              </Link>
            </p>
          ))}
          {!data.rows.length && <p>You’re all caught up.</p>}
          <Button
            disabled={!data.unread}
            onClick={async () => {
              try {
                await api("/notifications/read", "POST");
                bump((n) => n + 1);
              } catch (e) {
                toast.error(errorText(e));
              }
            }}
          >
            Mark all as read
          </Button>
          {full && <Pager page={page} set={go} total={data.total} />}
        </>
      )}
      {!full && <Link to="/notifications" onClick={() => set(false)}>View all notifications</Link>}
    </>
  );
  if (full) return <Panel>{contents}</Panel>;
  return (
    <div className="bell" onBlur={e => {
      if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) set(false);
    }} onKeyDown={e => {
      if (open && e.key === "Escape") {
        set(false);
        trigger.current?.focus();
      }
    }}>
      <button
        ref={trigger}
        aria-label={"Notifications, " + (data?.unread || 0) + " unread"}
        aria-controls={open ? listId : undefined}
        aria-expanded={open}
        className="liquid-glass"
        onClick={() => set(!open)}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          aria-hidden="true"
        >
          <path d="M4 17h16l-2-4v-3a6 6 0 0 0-12 0v3zM10 20h4" />
        </svg>
        <span>Alerts</span>
        {!!data?.unread && <small>{data.unread}</small>}
      </button>
      {open && (
        <aside id={listId} aria-label="Recent notifications" className="bell-list liquid-glass stack">{contents}</aside>
      )}
    </div>
  );
}
export function Expiry({ date }: { date: string }) {
  const days = Math.round(
    (Date.parse(date.slice(0, 10)) -
      Date.parse(new Date().toISOString().slice(0, 10))) /
      86400000,
  );
  return (
    <span
      className={"badge liquid-glass " + (days < 0 ? "rejected" : "pending")}
    >
      {days < 0 ? "Expired" : "Expires in " + days + " days"}
    </span>
  );
}
export async function download(path: string, filename: string, body?: Fields) {
  try {
    let b: Blob;
    if(session()?.demo && path.startsWith("/admin/export/accreditation/")) {
      const rows=await api<Record<string,string|number>[]>(path);
      const keys=["admission_batch","department","group_name","category","verified_claims","total_points"];
      if(path.endsWith("/csv")) {
        const quote=(value:unknown)=>'"'+String(value??"").replaceAll('"','""')+'"';
        b=new Blob([[keys.join(","),...rows.map(r=>keys.map(k=>quote(r[k])).join(","))].join("\r\n")],{type:"text/csv"});
      } else {
        const {jsPDF}=await import("jspdf");
        const doc=new jsPDF();let y=20;
        doc.text("Activity points by cohort",14,y);doc.setFontSize(10);
        for(const row of rows){for(const line of doc.splitTextToSize(keys.map(k=>row[k]).join(" | "),180)){
          y+=6;if(y>275){doc.addPage();y=20;}doc.text(line,14,y);
        }}
        b=doc.output("blob");
      }
    } else b = await api<Blob>(path, body ? "POST" : "GET", body);
    const url = URL.createObjectURL(b),
      a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (e) {
    toast.error(errorText(e));
  }
}
export function TagInput({ name }: { name: string }) {
  const [tags, set] = useState<string[]>([]),
    [v, type] = useState("");
  function commit() {
    const next = [
      ...new Set([
        ...tags,
        ...v
          .split(",")
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean),
      ]),
    ];
    set(next);
    type("");
  }
  return (
    <>
      <input
        placeholder="Add tags with a comma"
        value={v}
        onChange={(e) => type(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (["Enter", ","].includes(e.key)) {
            e.preventDefault();
            commit();
          }
        }}
      />
      <input
        type="hidden"
        name={name}
        value={[...tags, v.trim()].filter(Boolean).join(",")}
      />
      <span className="row">
        {tags.map((t) => (
          <button
            type="button"
            key={t}
            aria-label={"Remove " + t}
            className="chip liquid-glass"
            onClick={() => set(tags.filter((x) => x !== t))}
          >
            {t} ×
          </button>
        ))}
      </span>
    </>
  );
}
