import { useLayoutEffect, useSyncExternalStore } from "react";

const key = "certrack.theme";
const eventName = "certrack-theme-change";
const media = () => window.matchMedia("(prefers-color-scheme: dark)");
let temporaryChoice: string | undefined;
function choice() {
  try { return temporaryChoice ?? localStorage.getItem(key) ?? "light"; }
  catch { return temporaryChoice ?? "light"; }
}
function subscribe(update: () => void) {
  const query = media();
  query.addEventListener("change", update);
  window.addEventListener(eventName, update);
  window.addEventListener("storage", update);
  return () => {
    query.removeEventListener("change", update);
    window.removeEventListener(eventName, update);
    window.removeEventListener("storage", update);
  };
}
function resolved() {
  return choice() === "dark" || (choice() === "system" && media().matches) ? "dark" : "light";
}
export function useRouteTheme(path: string) {
  const theme = useSyncExternalStore(subscribe, resolved);
  useLayoutEffect(() => {
    if (path === "/") delete document.documentElement.dataset.appTheme;
    else document.documentElement.dataset.appTheme = theme;
  }, [path, theme]);
  return theme;
}
export function ThemeSelect() {
  const current = useSyncExternalStore(subscribe, choice);
  return <label className="theme-picker">Theme
    <select value={current} onChange={e => {
      const value = e.target.value;
      try { localStorage.setItem(key, value); temporaryChoice = undefined; }
      catch { temporaryChoice = value; }
      window.dispatchEvent(new Event(eventName));
    }}>
      <option value="light">Light</option><option value="dark">Dark</option>
      <option value="system">System</option>
    </select>
  </label>;
}
