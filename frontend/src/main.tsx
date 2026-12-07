import { demoLogin } from "./demo";
import { storeSession } from "./data";
import { Footer, LandingNav, LandingSections } from "./landing";
import { PublicRecord } from "./showcase";
import { Access, Offline } from "./session-ui";
import { ThemeSelect, useRouteTheme } from "./theme";

import { TokenPage } from "./workflow";
import React from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  Navigate,
  useNavigate,
  useSearchParams,
  useLocation,
} from "react-router-dom";
import { Toaster, toast } from "sonner";
import { QRCodeSVG } from "qrcode.react";
import { api, login, roles, session, errorText, type Role } from "./data";
import { Portal } from "./portal";
import { Brand } from "./brand";
import "./style.css";
import "./workspace.css";

const video =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260314_131748_f2ca2a28-fed7-44c8-b9a9-bd9acdd5ec31.mp4";
function Home() {
  const nav = React.useRef<HTMLElement>(null);
  React.useLayoutEffect(() => {
    const header = nav.current!;
    const measure = () =>
      header.parentElement?.style.setProperty(
        "--nav-height",
        header.offsetHeight + "px",
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="landing-page">
      <header ref={nav} className="landing-nav">
        <Brand />
        <LandingNav />
        <div className="actions">
          <Link to="/login">Log in</Link>
          <Link className="button liquid-glass" to="/signup">
            Get Started
          </Link>
        </div>
      </header>

      <div className="scene" id="home">
        <video
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover z-0"
          src={video}
          autoPlay
          muted
          playsInline
          loop
        />
        <main className="hero">
          <h1
            className="animate-fade-rise"
            style={{ fontFamily: "'Instrument Serif', serif" }}
          >
            Where <em>achievements</em> rise
            <br className="wide-break" /> <em>beyond the paperwork.</em>
          </h1>
          <p className="animate-fade-rise-delay">
            One quiet place for every certificate you earn and every event you
            attend. Students record, teachers approve, institutes stay
            organized, with no chasing, no chat threads, no paper.
          </p>
          <Link
            to="/signup"
            className="hero-cta button liquid-glass animate-fade-rise-delay-2"
          >
            Get Started
          </Link>
        </main>
      </div>
      <LandingSections />
    </div>
  );
}
function Auth({ mode }: { mode: "login" | "signup" | "forgot" }) {
  const navigate = useNavigate(),
    [params] = useSearchParams();
  const [busy, setBusy] = React.useState(false),
    [error, setError] = React.useState(""),
    [done, setDone] = React.useState(false);
  const title = {
    login: "Log in to CerTrack",
    signup: "Create your account",
    forgot: "Reset your password",
  }[mode];
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget)) as Record<
      string,
      string
    >;
    setBusy(true);
    setError("");
    try {
      if (mode === "login") {
        const result = await login(body);
        navigate("/" + result.user.role + "/overview", { replace: true });
      } else {
        await api("/auth/" + mode, "POST", body);
        if (mode === "signup") {
          toast.success("Account created. Log in to continue.");
          navigate("/login?role=" + body.role);
        } else setDone(true);
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-screen">
      <section className="auth-card liquid-glass">
        <Brand />
        <h1>{title}</h1>
        {done ? (
          <p role="status">
            If an account exists for this email, check your inbox for a reset link.
          </p>
        ) : (
          <form onSubmit={submit}>
            {mode === "signup" && (
              <label>
                Name
                <input name="name" autoComplete="name" required />
              </label>
            )}
            <label>
              Email
              <input name="email" type="email" autoComplete="email" required />
            </label>
            {mode !== "forgot" && (
              <>
                <label>
                  Password
                  <input
                    name="password"
                    type="password"
                    autoComplete={
                      mode === "login" ? "current-password" : "new-password"
                    }
                    required
                  />
                </label>
                <label>
                  Role
                  <select
                    name="role"
                    defaultValue={
                      roles.includes(params.get("role") as Role)
                        ? params.get("role")!
                        : "student"
                    }
                  >
                    {roles.map((r) => (
                      <option key={r} value={r}>
                        {r[0].toUpperCase() + r.slice(1)}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="liquid-glass" disabled={busy}>
              {busy
                ? "Please wait…"
                : {
                    login: "Log in",
                    signup: "Create account",
                    forgot: "Send reset link",
                  }[mode]}
            </button>
          </form>
        )}
        <div className="auth-links">
          {mode === "login" ? (
            <>
              <Link to="/forgot">Forgot password?</Link>
              <Link to="/signup">Create account</Link>
            </>
          ) : (
            <Link to="/login">Back to login</Link>
          )}
        </div>
        {mode === "login" && (
          <div className="demo-entry">
            <p>Try demo</p>
            <div className="row">
              {roles.map((role) => (
                <button
                  key={role}
                  className="liquid-glass capitalize"
                  onClick={() => {
                    try {
                      const s = demoLogin({
                        email: role + "@certrack.demo",
                        role,
                        password: "CerTrackDemo12!",
                      });
                      storeSession(s);
                      navigate("/" + role + "/overview", { replace: true });
                    } catch (e) {
                      toast.error(errorText(e));
                    }
                  }}
                >
                  {role}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
function QR() {
  return (
    <main className="auth-screen">
      <section className="auth-card liquid-glass">
        <Brand />
        <h1>Scan to log in.</h1>
        <p>Scan the code with your other device to open the login page.</p>
        <div className="qr">
          <QRCodeSVG
            value={location.origin + "/login"}
            size={208}
            marginSize={4}
          />
        </div>
        <Link className="button" to="/login">Log in on this device</Link>
      </section>
    </main>
  );
}
function Guard({ role }: { role: Role }) {
  const s = session(true);
  return s?.user.role === role ? (
    <Access role={role}>
      <Portal key={role} user={s.user} demo={!!s.demo} />
    </Access>
  ) : (
    <Navigate replace to="/login" />
  );
}
function PublicFooter() {
  const { pathname } = useLocation();
  return /^\/(student|teacher|admin)(\/|$)/.test(pathname) ? null : <Footer />;
}
function NotificationRedirect() {
  const user = session(true)?.user;
  return <Navigate replace to={user ? "/" + user.role + "/notifications" : "/login"} />;
}
function Screens() {
  const { pathname } = useLocation();
  const theme = useRouteTheme(pathname);
  const isAccount = !/^\/(student|teacher|admin)(\/|$)/.test(pathname) && pathname !== "/";

  return (
    <>
      {isAccount && <div className="account-tools"><ThemeSelect /></div>}
      <Offline />
      <Routes>
        <Route path="/" element={<Home />} />
        {(["login", "signup", "forgot"] as const).map((mode) => (
          <Route
            key={mode}
            path={"/" + mode}
            element={<Auth key={mode} mode={mode} />}
          />
        ))}
        {roles.map((role) => (
          <Route
            key={role}
            path={"/" + role + "/*"}
            element={<Guard role={role} />}
          />
        ))}
        <Route path="/verify/:code" element={<PublicRecord />} />
        <Route path="/u/:username" element={<PublicRecord portfolio />} />
        <Route
          path="/notifications"
          element={
            <Access>
              <NotificationRedirect />
            </Access>
          }
        />
        <Route path="/reset/:token" element={<TokenPage />} />
        <Route path="/verify-email/:token" element={<TokenPage verify />} />
        <Route path="/qr" element={<QR />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <PublicFooter />
      <Toaster theme={pathname === "/" ? "dark" : theme} position="bottom-right" />
    </>
  );
}
const appRoot =
  import.meta.hot?.data.root ?? createRoot(document.getElementById("root")!);
if (import.meta.hot) import.meta.hot.data.root = appRoot;
appRoot.render(<BrowserRouter><Screens /></BrowserRouter>);
