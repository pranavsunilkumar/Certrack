// @vitest-environment jsdom
import { afterEach, test, expect, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { Access } from "../src/session-ui";
import { Editor } from "../src/ui";
import { Bell } from "../src/convenience";
import { TeacherClaims } from "../src/passport";
import * as data from "../src/data";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
test("mentor controls identify the student when two claims have the same title", async () => {
  vi.spyOn(data, "api").mockResolvedValue(["Asha","Sam"].map(student => ({
    id: student, title: "Robotics final", student, status: "pending", intake_stage: "review",
    trust_level: "Self-declared", points_claimed: 8, flags: [],
  })));
  render(<TeacherClaims />);
  for (const student of ["Asha","Sam"]) {
    const name = "Robotics final · " + student;
    expect(await screen.findByRole("region", {name})).toBeTruthy();
    expect(screen.getByRole("button", {name:"Verify " + name})).toBeTruthy();
    expect(screen.getByRole("button", {name:"Send back " + name})).toBeTruthy();
    expect(screen.getByRole("checkbox", {name:"Select for bulk verification · " + name})).toBeTruthy();
  }
});
test("guard redirects missing or wrong-role sessions", async () => {
  vi.spyOn(data, "session").mockReturnValue({
    token: "demo",
    user: {
      id: "1",
      role: "student",
      name: "Test",
      email: "demo@example.test",
    },
  });
  render(
    <MemoryRouter initialEntries={["/teacher"]}>
      <Routes>
        <Route
          path="/teacher"
          element={<Access role="teacher">Private</Access>}
        />
        <Route path="/login" element={<p>Login screen</p>} />
      </Routes>
    </MemoryRouter>,
  );
  expect(await screen.findByText("Login screen")).toBeTruthy();
});
test("request form rejects reversed dates", async () => {
  const save = vi.fn();
  render(
    <Editor
      submit="Submit"
      fields={[
        { key: "start_date", type: "date" },
        { key: "end_date", type: "date" },
      ]}
      onSave={save}
    />,
  );
  fireEvent.change(screen.getByLabelText("Start date"), {
    target: { value: "2027-02-02" },
  });
  fireEvent.change(screen.getByLabelText("End date"), {
    target: { value: "2027-02-01" },
  });
  fireEvent.click(screen.getByRole("button"));
  const error = await screen.findByRole("alert");
  const end = document.activeElement as HTMLInputElement;
  expect(end.name).toBe("end_date");
  expect(end.value).toBe("2027-02-01");
  expect(end.getAttribute("aria-invalid")).toBe("true");
  expect(end.getAttribute("aria-describedby")).toBe(error.id);
  expect(save).not.toHaveBeenCalled();
});
test("certificate review preserves edits after a failed save and waits for confirmation", async () => {
  const save = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const fields = ["name","organization","link","issue_date","expiry_date","credential_id"].map(key => ({key}));
  render(<Editor submit="Save certificate" fields={fields} onSave={save} />);
  fireEvent.change(screen.getByLabelText("Name"), {target:{value:"Robotics final"}});
  fireEvent.click(screen.getByRole("button", {name:"Review details"}));
  expect(await screen.findByText("Robotics final")).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", {name:"Save certificate"}));
  expect(save).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", {name:"Back to details"}));
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Robotics final");
  fireEvent.click(screen.getByRole("button", {name:"Review details"}));
  fireEvent.click(screen.getByRole("button", {name:"Save certificate"}));
  expect(save).toHaveBeenCalledTimes(2);
  expect(await screen.findByRole("button", {name:"Review details"})).toBeTruthy();
});
test("bell shows unread count, latest items and mark-all action", async () => {
  const api = vi.spyOn(data, "api").mockResolvedValue({
    rows: [
      {
        id: "1",
        title: "Request approved",
        body: "Workshop",
        link: "/student",
      },
    ],
    total: 1,
    unread: 1,
  });
  render(
    <MemoryRouter>
      <Bell />
    </MemoryRouter>,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Notifications, 1 unread" }),
  );
  expect(await screen.findByText("Request approved")).toBeTruthy();
  fireEvent.click(screen.getByText("Mark all as read"));
  expect(api).toHaveBeenCalledWith("/notifications/read", "POST");
});
test("demo users share decisions, notifications, tags and restored certificates", async () => {
  const saved = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => saved.set(k, v),
    removeItem: (k: string) => saved.delete(k),
  });
  try {
    const { demoLogin, demoApi } = await import("../src/demo");
    const login = (role: string, email = role + "@certrack.demo") =>
      demoLogin({ role, email, password: "CerTrackDemo12!" }).user;
    const s = login("student"),
      t = login("teacher"),
      a = login("admin");
    expect(()=>demoApi(t,"/admin/attention","GET")).toThrow();
    const csv = 'name,email,institute,department\n"Lee, Sam",sam@example.test,Northbridge,CSE';
    expect(demoApi(a,"/admin/import/preview","POST",{csv})).toMatchObject({invalid:0,total:1});
    expect(demoApi(a,"/admin/import/confirm","POST",{csv})).toEqual({count:1});
    expect(demoApi(a,"/admin/import/preview","POST",{csv})).toMatchObject({invalid:1});
    demoApi(s, "/student/certificates", "POST", {
      name: "Demo certificate",
      tags: "SQL, Git",
    });
    const certs = demoApi(
      s,
      "/student/certificates?q=Demo&tag=sql",
      "GET",
    ) as data.RecordItem[];
    expect(certs).toHaveLength(1);
    demoApi(s, "/student/certificates/" + certs[0].id, "DELETE");
    demoApi(a, "/admin/certificates/" + certs[0].id + "/restore", "POST");
    demoApi(s, "/student/requests", "POST", {
      event_name: "Demo workshop",
      start_date: "2027-01-01",
      end_date: "2027-01-09",
    });
    const queue = demoApi(
      t,
      "/teacher/requests?status=pending",
      "GET",
    ) as data.RecordItem[];
    const row = queue.find((r) => r.event_name === "Demo workshop")!;
    expect(row.flags?.length).toBeGreaterThan(0);
    demoApi(t, "/teacher/bulk/approve", "POST", {
      ids: row.id,
      remark: "Good luck",
    });
    expect(
      (demoApi(s, "/notifications", "GET") as { unread: number }).unread,
    ).toBe(2);
    demoApi(s, "/notifications/read", "POST");
    expect(
      (demoApi(s, "/notifications", "GET") as { unread: number }).unread,
    ).toBe(0);
    expect(
      (demoApi(s, "/student/feed/topics", "GET") as { total: number }).total,
    ).toBeGreaterThan(0);
  } finally {
    vi.unstubAllGlobals();
  }
});
test("demo seed powers each role and persists actions across logins", async () => {
  const records = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => records.get(k) ?? null,
    setItem: (k: string, v: string) => records.set(k, v),
  });
  try {
    const { demoLogin, demoApi } = await import("../src/demo");
    const login = (role: string) =>
      demoLogin({
        email: role + "@certrack.demo",
        role,
        password: "CerTrackDemo12!",
      }).user;
    const student = login("student"),
      teacher = login("teacher"),
      admin = login("admin");
    expect(student.name).toBe("Neha Mruthunjaya Manashetty");
    expect(teacher.name).toBe("G Manjula Srihari");
    expect(demoApi(student, "/student/certificates", "GET")).toHaveLength(13);
    const requests = demoApi(
      student,
      "/student/requests",
      "GET",
    ) as data.RecordItem[];
    expect(requests).toHaveLength(5);
    expect(demoApi(student, "/student/balance", "GET")).toMatchObject({
      used: 4,
      day_limit: 10,
    });
    expect(demoApi(teacher, "/teacher/students", "GET")).toHaveLength(25);
    expect(
      demoApi(teacher, "/teacher/requests?status=pending", "GET"),
    ).toHaveLength(4);
    expect(demoApi(admin, "/admin/stats", "GET")).toMatchObject({
      students: 130,
      teachers: 4,
      institutes: 1,
      requests_today: 5,
      total_requests: 298,
      pending: 4,
    });
    expect(
      (demoApi(admin, "/admin/analytics", "GET") as data.Analytics).daily,
    ).toHaveLength(120);
    demoApi(
      student,
      "/student/requests/" +
        requests.find((r) => r.status === "pending")!.id +
        "/withdraw",
      "POST",
    );
    expect(
      (
        demoApi(
          login("student"),
          "/student/requests",
          "GET",
        ) as data.RecordItem[]
      ).filter((r) => r.status === "withdrawn"),
    ).toHaveLength(2);
    demoApi(admin, "/admin/institutes", "POST", { name: "Test College" });
    expect(demoApi(login("admin"), "/admin/institutes", "GET")).toHaveLength(2);
  } finally {
    vi.unstubAllGlobals();
  }
});

test("activity passport core loop: claim once, teacher verify, revoke, edit lock, and admin rule cap", async () => {
  const records = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => records.get(k) ?? null,
    setItem: (k: string, v: string) => records.set(k, v),
  });
  try {
    const { demoLogin, demoApi } = await import("../src/demo");
    const login = (role: string) =>
      demoLogin({
        email: role + "@certrack.demo",
        role,
        password: "CerTrackDemo12!",
      }).user;
    const student = login("student"),
      teacher = login("teacher"),
      admin = login("admin");

    // 1. Neha starts at 62 / 100 verified points
    const initial = demoApi(student, "/student/passport", "GET") as {
      summary: { verified_total: number; total_required: number };
    };
    expect(initial.summary.verified_total).toBe(62);
    expect(initial.summary.total_required).toBe(100);

    // 2. Submit one claim with leave request + duplicate file hash check
    const claim = demoApi(student, "/student/claims", "POST", {
      title: "Smart India Hackathon Finals",
      organization: "DSATM",
      category_id: "cat-hackathons",
      level: "National",
      hours: "24",
      start_date: "2026-12-10",
      end_date: "2026-12-11",
      request_leave: "true",
      leave_type: "Hackathon",
      file_hash: "a3f9c2d1e04b7890",
    }) as { id: string; flags: string[]; certificate_id: string; leave_request_id: string };
    expect(claim.flags).toContain("Duplicate file hash detected");
    expect(claim.leave_request_id).toBeTruthy();

    const queue = () => demoApi(teacher, "/teacher/claims?status=pending", "GET") as {id:string}[];
    expect(queue().some(c=>c.id===claim.id)).toBe(false);
    expect(()=>demoApi(teacher,"/teacher/claims/"+claim.id+"/approve","POST")).toThrow();
    demoApi(student,"/student/claims/"+claim.id+"/proof","POST",{
      file_url:"/demo-files/new-proof",file_type:"application/pdf",file_hash:"a3f9c2d1e04b7890",
    });
    demoApi(student,"/student/claims/"+claim.id+"/submit","POST");
    expect(queue().some(c=>c.id===claim.id)).toBe(true);
    expect(()=>demoApi(teacher,"/teacher/profile","PUT",{name:teacher.name,department:"Other"})).toThrow();
    demoApi(admin,"/admin/users/"+teacher.id,"PUT",{action:"hod",value:"false"});
    demoApi(admin,"/admin/users/"+teacher.id,"PUT",{action:"department",value:"Other"});
    expect(queue().some(c=>c.id===claim.id)).toBe(false);
    expect(()=>demoApi(teacher,"/teacher/claims/"+claim.id+"/approve","POST")).toThrow();
    demoApi(admin,"/admin/users/"+teacher.id,"PUT",{action:"department",value:"CSE"});
    expect(()=>demoApi(teacher,"/teacher/claims/bulk/verify","POST",{ids:claim.id})).toThrow(/warnings/i);
    demoApi(teacher,"/teacher/claims/"+claim.id+"/approve","POST",{remark:"Verified"});
    const leave=demoApi(student,"/student/requests","GET") as {id:string;status:string}[];
    expect(leave.find(l=>l.id===claim.leave_request_id)?.status).toBe("pending");
    const {code}=demoApi(student,"/student/statements","POST") as {code:string};
    const {demoPublic}=await import("../src/demo-features");
    expect(demoPublic("/public/verify/"+code)).toMatchObject({current:true});
    const afterApprove = demoApi(student, "/student/passport", "GET") as {
      summary: { verified_total: number };
    };
    expect(afterApprove.summary.verified_total).toBe(77);
    const certsAfterApprove = demoApi(student, "/student/certificates", "GET") as data.RecordItem[];
    expect(certsAfterApprove.find(c => c.id === claim.certificate_id)?.trust_level).toBe("Faculty-verified");
    expect((demoPublic("/public/portfolio/neha-1dt23cg030") as { profile: { verified_total: number } }).profile.verified_total).toBe(77);
    const reportAfterApprove = demoApi(admin, "/admin/export/accreditation", "GET") as { department: string; category: string; verified_claims: number; total_points: number }[];
    const hackathonsBeforeRevoke = reportAfterApprove.find(r => r.department === "CSE" && r.category === "Hackathons & Coding Contests")?.total_points ?? 0;
    expect(hackathonsBeforeRevoke).toBeGreaterThanOrEqual(27);
    const internshipsBeforeRevoke = reportAfterApprove.find(r => r.department === "CSE" && r.category === "Internships & Industry Training")?.total_points ?? 0;

    // 4. Editing a verified certificate returns it & linked claim to review and reverses points
    demoApi(student, "/student/certificates/" + claim.certificate_id, "PUT", {
      name: "Smart India Hackathon Finals (Updated)",
    });
    const afterEdit = demoApi(student, "/student/passport", "GET") as {
      summary: { verified_total: number };
    };
    expect(afterEdit.summary.verified_total).toBe(62);
    expect(demoPublic("/public/verify/"+code)).toMatchObject({current:false});

    // 5. Teacher revokes an approved claim -> reverses points in ledger, record, portfolio, and reports without altering leave history
    demoApi(teacher, "/teacher/claims/claim-neha-1/revoke", "POST", {
      remark: "Needs updated internship letter",
    });
    const afterRevoke = demoApi(student, "/student/passport", "GET") as {
      summary: { verified_total: number };
    };
    expect(afterRevoke.summary.verified_total).toBe(42);
    expect((demoPublic("/public/portfolio/neha-1dt23cg030") as { profile: { verified_total: number } }).profile.verified_total).toBe(42);
    const certsAfterRevoke = demoApi(student, "/student/certificates", "GET") as data.RecordItem[];
    const revokedCert = certsAfterRevoke.find(c => c.name === "Machine Learning, 1-month internship");
    expect(revokedCert?.trust_level).toBe("Self-declared");
    expect(revokedCert?.revoked_at).toBeTruthy();
    const reportAfterRevoke = demoApi(admin, "/admin/export/accreditation", "GET") as { department: string; category: string; verified_claims: number; total_points: number }[];
    const internshipsAfterRevoke = reportAfterRevoke.find(r => r.department === "CSE" && r.category === "Internships & Industry Training")?.total_points ?? 0;
    expect(internshipsAfterRevoke).toBe(internshipsBeforeRevoke - 20);
    expect((demoApi(student, "/student/requests", "GET") as { id: string; status: string }[]).find(l => l.id === claim.leave_request_id)?.status).toBe("pending");

    const rules = demoApi(admin,"/admin/rules","GET") as import("../src/passport").RuleSet[];
    const rule = rules.find(r=>r.student_type==="Regular")!;
    const changes = {...rule,version:rule.version||1,total_required:40,categories:rule.categories!.map(c=>({...c,cap:10}))};
    demoApi(admin,"/admin/rules/publish","POST",{definition:JSON.stringify(changes)});
    const summary=(demoApi(student,"/student/passport","GET") as import("../src/passport").PassportData).summary;
    expect(summary.verified_total).toBe(42);
    expect(summary.eligible).toBe(false);
    expect(summary.groups.some(g=>g.gap>0)).toBe(true);
    const add=(level:string)=>{
      const c=demoApi(student,"/student/claims","POST",{title:"City hackathon",category_id:"cat-hackathons",level,hours:"24",link:"https://example.edu/proof"}) as {id:string};
      demoApi(student,"/student/claims/"+c.id+"/submit","POST");
      return c.id;
    };
    const college=add("College"), national=add("National");
    const verify=(id:string)=>demoApi(teacher,"/teacher/claims/"+id+"/approve","POST") as {points_awarded:number};
    expect(verify(college).points_awarded).toBe(0);
    expect(verify(national).points_awarded).toBe(0);
    expect(()=>verify(add("College"))).toThrow(/higher/i);
    const final=demoApi(student,"/student/passport","GET") as import("../src/passport").PassportData;
    expect(final.claims.find(c=>c.id===college)?.status).toBe("revoked");
    expect(final.claims.filter(c=>c.title==="City hackathon" && c.status==="approved")).toHaveLength(1);
    expect(final.ledger.reduce((n,e)=>n+e.points_delta,0)).toBe(final.summary.verified_total);
  } finally {
    vi.unstubAllGlobals();
  }
});
