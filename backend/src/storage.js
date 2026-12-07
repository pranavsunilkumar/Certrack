import { validate } from "./security.js";
import multer from "multer";
import { randomUUID, createHash } from "node:crypto";
import { mkdir, writeFile, unlink, readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
const driver = process.env.STORAGE_DRIVER || "local";
if (
  !["s3", "local"].includes(driver) ||
  (process.env.NODE_ENV === "production" && driver !== "s3")
)
  throw new Error("Select private S3 storage for production");
const client =
  driver === "s3" ? new S3Client({ region: process.env.AWS_REGION }) : null;
const dir = resolve(process.env.UPLOAD_DIR || "uploads");
const parser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 2, fields: 32, fieldSize: 16000 },
  fileFilter: (req, file, cb) =>
    ["image/png", "image/jpeg", "application/pdf"].includes(file.mimetype)
      ? cb(null, true)
      : cb(
          Object.assign(new Error("Choose a PDF, JPG or PNG"), { status: 400 }),
        ),
}).fields([
  { name: "file", maxCount: 1 },
  { name: "thumbnail", maxCount: 1 },
]);
export function upload(req, res, next) {
  parser(req, res, (e) => {
    if (e) e.status = e.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    if (e) return next(e);
    req.file = req.files?.file?.[0];
    req.thumbnail = req.files?.thumbnail?.[0];
    if (
      req.thumbnail &&
      (!req.originalUrl.split("?")[0].endsWith("/student/certificates") ||
        !req.thumbnail.mimetype.startsWith("image/"))
    )
      return next(
        Object.assign(new Error("Choose a JPG or PNG certificate thumbnail"), {
          status: 400,
        }),
      );
    validate(req, res, next);
  });
}
export async function storeFile(file) {
  if (!file) return null;
  const b = file.buffer;
  const kind =
    b.subarray(0, 5).toString() === "%PDF-"
      ? "application/pdf"
      : b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
        ? "image/png"
        : b[0] === 255 && b[1] === 216 && b[2] === 255
          ? "image/jpeg"
          : null;
  if (kind !== file.mimetype)
    throw Object.assign(new Error("File contents do not match its type"), {
      status: 400,
    });
  const key = randomUUID();
  if (client)
    await client.send(
      new PutObjectCommand({
        Bucket: process.env.S3_BUCKET,
        Key: key,
        Body: b,
        ContentType: kind,
      }),
    );
  else {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, key), b, { flag: "wx" });
  }
  return {
    url: "/files/" + key,
    name: file.originalname.slice(0, 255),
    type: kind,
    size: file.size,
    hash: createHash("sha256").update(b).digest("hex"),
  };
}
export async function removeFile(file) {
  if (!file) return;
  const key = file.url.split("/").pop();
  if (client)
    await client.send(
      new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }),
    );
  else await unlink(join(dir, key));
}
export async function readStored(key) {
  if (client) {
    const result = await client.send(
      new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }),
    );
    return Buffer.from(await result.Body.transformToByteArray());
  }
  return readFile(join(dir, key));
}
