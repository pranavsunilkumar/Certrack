import type { Fields } from "../data";
import type { Store } from "../demo";

function readRows(source: string) {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false, closed = false;
  const text = source.replace(/^\uFEFF/, "");
  for (let i = 0; i <= text.length; i++) {
    const c = i === text.length ? "\n" : text[i];
    if (quoted && c === '"' && text[i + 1] === '"') { field += '"'; i++; }
    else if (quoted && c === '"') { quoted = false; closed = true; }
    else if (quoted) field += c;
    else if (c === "," || c === "\n" || c === "\r") {
      row.push(field.trim());
      field = ""; closed = false;
      if (c !== ",") {
        if (row.some(Boolean)) rows.push(row);
        row = [];
        if (c === "\r" && text[i + 1] === "\n") i++;
      }
    } else if (c === '"' && !field && !closed) quoted = true;
    else if (c === '"' || (closed && c.trim())) throw Error("Invalid CSV quoting.");
    else field += c;
  }
  if (quoted) throw Error("Invalid CSV quoting.");
  return rows;
}

export function studentImport(db: Store, csv: string, mode: string, query: URLSearchParams, actor: string) {
  const [header, ...lines] = readRows(csv);
  if (!header || !lines.length || lines.length > 500) throw Error("Use a CSV with 1 to 500 students.");
  const seen = new Set(db.users.map(u => u.email.toLowerCase()));
  const rows = lines.map(line => {
    if (line.length !== header.length) throw Error("Check the number of columns in each row.");
    const record: Fields = Object.fromEntries(header.map((key,i) => [key,line[i]]));
    const {name="", institute="", department=""} = record;
    const email = (record.email || "").toLowerCase();
    const error = !name ? "Name required" : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? "Invalid email" : seen.has(email) ? "Duplicate email" : "";
    seen.add(email);
    return {name,email,institute,department,error};
  });
  const invalid = rows.filter(row => row.error).length;
  if (mode === "preview") {
    const needle = (query.get("q") || "").toLowerCase(), page = Math.max(1,Number(query.get("page")) || 1);
    const matches = rows.filter(row => Object.values(row).some(v => v.toLowerCase().includes(needle)));
    return {rows:matches.slice((page-1)*20,page*20),page,limit:20,total:matches.length,invalid};
  }
  if (mode !== "confirm" || invalid) throw Error("Resolve all row errors before importing.");
  const at = new Date().toISOString();
  for (const {name,email,institute,department} of rows) {
    const id = crypto.randomUUID();
    db.users.push({id,name,email,role:"student",is_active:true});
    db.profiles[id] = {name,institute,department};
    db.events.push({kind:"signup",user_id:id,at});
  }
  db.events.push({kind:"import",user_id:actor,at});
  return {count:rows.length};
}
