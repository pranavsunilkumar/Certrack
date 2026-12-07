import { openDB } from "idb";
import type { Fields } from "../data";
const database = () =>
  openDB("certrack-demo-attachments", 1, {
    upgrade(db) {
      db.createObjectStore("files");
    },
  });
export async function saveFiles(data: FormData) {
  const fields: Fields = {};
  const paths: string[] = [];
  try {
    for (const [key, value] of data) {
      if (typeof value === "string") {
        fields[key] = value;
        continue;
      }
      if (!value.name) continue;
      const path = "/demo-files/" + crypto.randomUUID();
      const db = await database();
      await db.put("files", value, path);
      paths.push(path);
      if (key === "thumbnail") fields.thumbnail_url = path;
      else {
        if(!crypto.subtle)throw Error("Open CerTrack over HTTPS or localhost to verify proof files.");
        const digest=await crypto.subtle.digest("SHA-256",await value.arrayBuffer());
        const file_hash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");
        Object.assign(fields, {
          file_url: path,
          file_name: value.name,
          file_type: value.type,
          file_size: String(value.size),
          ...(file_hash ? { file_hash } : {}),
        });
      }
    }
    return { fields, paths };
  } catch (error) {
    await removeFiles(paths);
    throw error;
  }
}
export async function readFile(path: string): Promise<Blob> {
  if (path === "/demo-files/sample")
    return new Blob(
      [
        '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="220" viewBox="0 0 420 220"><rect width="420" height="220" fill="#faf9f4"/><rect x="12" y="12" width="396" height="196" fill="none" stroke="#85919a"/><g fill="#183140" font-family="serif" text-anchor="middle"><text x="210" y="85" font-size="18">DSATM · Bengaluru</text><text x="210" y="125" font-size="28">Event invitation</text><text x="210" y="160" font-size="14">Sample supporting document</text></g></svg>',
      ],
      { type: "image/svg+xml" },
    );
  const file = await (await database()).get("files", path);
  if (!file) throw Error("Attachment unavailable");
  return file;
}
export async function removeFiles(paths?: string[]) {
  const db = await database();
  if (paths) await Promise.all(paths.map((path) => db.delete("files", path)));
  else await db.clear("files");
}
