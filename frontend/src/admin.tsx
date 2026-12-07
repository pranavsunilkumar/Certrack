export { RulesEngine } from "./passport";
import { School } from "lucide-react";
import { Modal } from "./workflow";
import {
  InstituteSettings,
  ImportStudents,
  ManageUser,
  ExportButtons,
} from "./power";
import { useState } from "react";
import {
  BarChart,
  Bar,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Button,
  Chips,
  Editor,
  Empty,
  Loader,
  Panel,
  RequestCard,
  Table,
  label,
  useChange,
} from "./ui";
import { roles, type Analytics, type Point, type RecordItem } from "./data";
import { DeleteDialog } from "./components/ui/alert-dialog";
function Metrics({ values }: { values: Record<string, string | number> }) {
  return (
    <div className="stats">
      {Object.entries(values).map(([k, v]) => (
        <Panel key={k}>
          <small>{label(k)}</small>
          <div className="metric">{v}</div>
        </Panel>
      ))}
    </div>
  );
}
export function Dashboard() {
  return (
    <Loader<Record<string, number>> path="/admin/stats">
      {(v) => <Metrics values={v} />}
    </Loader>
  );
}
export function Institutes() {
  const { version, change, busy } = useChange(),
    path = "/admin/institutes";
  return (
    <div className="stack">
      <div className="settings-split">
        <Editor
          title="Add an institute"
          fields={[{ key: "name", required: true }]}
          submit="Add institute"
          busy={busy}
          onSave={(b) => change(path, "POST", b, "Institute added")}
        />
        <Panel>
          <School />
          <h3>Institute directory</h3>
          <p>
            Each institute has its own annual leave allowance and event types.
            Update its policy from the cards below.
          </p>
        </Panel>
      </div>
      <Loader<RecordItem[]> path={path} version={version}>
        {(rows) =>
          rows.length ? (
            rows.map((r) => (
              <Panel key={r.id}>
                <div className="row spread">
                  <h3>{r.name}</h3>
                  <DeleteDialog
                    name={r.name!}
                    disabled={busy}
                    onDelete={() =>
                      void change(
                        path + "/" + r.id,
                        "DELETE",
                        undefined,
                        "Institute removed",
                      )
                    }
                  />
                </div>
                <InstituteSettings r={r} />
              </Panel>
            ))
          ) : (
            <Empty>Add your first institute above.</Empty>
          )
        }
      </Loader>
    </div>
  );
}
export function Users() {
  const [role, set] = useState("student"),
    [version, bump] = useState(0);
  return (
    <>
      <Chips value={role} set={set} options={roles} />
      <ExportButtons kind="users" filters={{ role }} />
      <details open={new URLSearchParams(location.search).get("import")==="1" || undefined}>
        <summary>Import students from CSV</summary>
        <ImportStudents />
      </details>
      <Loader<RecordItem[]>
        version={version}
        path={"/admin/users?role=" + role}
      >
        {(rows) => (
          <>
            <Table
              rows={rows}
              columns={["name", "email", "role"]}
              action={(u) => (
                <ManageUser u={u} refresh={() => bump((v) => v + 1)} />
              )}
            />
          </>
        )}
      </Loader>
    </>
  );
}
export function AllRequests() {
  const [selected, select] = useState<RecordItem>();
  const [status, set] = useState("All"),
    [page, setPage] = useState(1),
    { version, busy, change } = useChange(),
    limit = 20;
  return (
    <>
      <Chips
        options={["All", "pending", "approved", "rejected", "withdrawn"]}
        value={status}
        set={(s) => {
          set(s);
          setPage(1);
        }}
      />
      <ExportButtons
        kind="requests"
        filters={{ status: status === "All" ? "" : status }}
      />
      <Loader<{ rows: RecordItem[]; total: number }>
        version={version}
        path={
          "/admin/requests?status=" +
          (status === "All" ? "" : status) +
          "&page=" +
          page +
          "&limit=" +
          limit
        }
      >
        {({ rows, total }) => (
          <div className="stack">
            {rows.length ? (
              <Table
                rows={rows}
                columns={[
                  "student",
                  "event_name",
                  "type",
                  "start_date",
                  "end_date",
                  "status",
                ]}
                action={(r) => (
                  <div className="row">
                    <Button onClick={() => select(r)}>View</Button>
                    <Button
                      disabled={busy || r.status !== "approved" || r.mail_sent}
                      onClick={() =>
                        void change(
                          "/admin/requests/" + r.id + "/notify",
                          "POST",
                          undefined,
                          "Marked as notified",
                        )
                      }
                    >
                      {r.mail_sent ? "Notified" : "Mark as notified"}
                    </Button>
                  </div>
                )}
              />
            ) : (
              <Empty>No requests match this filter.</Empty>
            )}
            {selected && (
              <Modal
                title={selected.event_name || "Request"}
                close={() => select(undefined)}
              >
                <RequestCard r={selected} />
              </Modal>
            )}
            {total > limit && (
              <div className="row">
                <Button disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  Previous
                </Button>
                <span>
                  Page {page} of {Math.ceil(total / limit)}
                </span>
                <Button
                  disabled={page * limit >= total}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </Button>
              </div>
            )}
          </div>
        )}
      </Loader>
    </>
  );
}
function Chart({ title, data }: { title: string; data: Point[] }) {
  return (
    <Panel>
      <h3>{title}</h3>
      {data.length ? (
        <>
          <div className="chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ left: -25, right: 10, top: 10 }}>
                <XAxis
                  dataKey="label"
                  tick={{ fill: "var(--subtle)", fontSize: "var(--help)" }}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: "var(--subtle)", fontSize: "var(--help)" }}
                />
                <Tooltip
                  contentStyle={{
                    background: "var(--surface)",
                    border: "1px solid var(--line)",
                    borderRadius: "var(--radius)",
                  }}
                  cursor={{ fill: "var(--selected)" }}
                />
                <Bar
                  name="Count"
                  dataKey="value"
                  fill="var(--action)"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={44}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <details>
            <summary>View chart data</summary>
            {data.map((p) => (
              <p key={p.label}>
                {p.label} · {p.value}
              </p>
            ))}
          </details>
        </>
      ) : (
        <p>No activity recorded yet.</p>
      )}
    </Panel>
  );
}
export function AnalyticsPage() {
  return (
    <Loader<Analytics> path="/admin/analytics">
      {(a) => {
        const counts = Object.fromEntries(
            a.breakdown.map((p) => [p.label, p.value]),
          ),
          approved = counts.approved || 0,
          rejected = counts.rejected || 0;
        return (
          <div className="stack">
            <ExportButtons kind="analytics" />
            <Metrics
              values={{
                active_users_last_7_days: a.active,
                approval_rate:
                  approved + rejected
                    ? Math.round((approved * 100) / (approved + rejected)) + "%"
                    : "—",
                approved,
                rejected,
                pending: counts.pending || 0,
              }}
            />
            <div className="charts">
              {[
                ["Signups per day", "signup"],
                ["Logins per day", "login"],
                ["Requests per day", "request_created"],
                ["Certificates per day", "certificate_added"],
              ].map(([t, k]) => (
                <Chart
                  key={k}
                  title={t}
                  data={a.daily.filter((p) => p.kind === k)}
                />
              ))}
              <Chart title="Approval breakdown" data={a.breakdown} />
              <Chart title="Monthly growth" data={a.monthly} />
              <Chart title="Top institutes by students" data={a.top} />
            </div>
          </div>
        );
      }}
    </Loader>
  );
}
