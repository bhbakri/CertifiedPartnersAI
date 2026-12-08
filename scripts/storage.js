import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const inside = (parent, child) => {
  const path = relative(parent, child);
  return path === "" || (!path.startsWith("..") && !isAbsolute(path));
};
export function storagePaths(env = process.env) {
  return {
    research: resolve(env.RESEARCH_DATA_DIR || ".runtime/research"),
    dashboard: resolve(env.DASHBOARD_STATE_FILE || ".runtime/dashboard.json"),
  };
}
function collect(directory, root = directory) {
  if (!existsSync(directory)) return [];
  if (lstatSync(directory).isSymbolicLink())
    throw new Error("Storage directory must not be a symbolic link.");
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink())
      throw new Error(
        "Storage contains a symbolic link; review it before backing up.",
      );
    if (entry.isDirectory()) files.push(...collect(path, root));
    else if (entry.isFile() && entry.name.endsWith(".json"))
      files.push({
        path,
        relative: relative(root, path).split("\\").join("/"),
      });
  }
  return files;
}
function readJson(path) {
  const bytes = readFileSync(path);
  JSON.parse(bytes.toString("utf8"));
  return bytes;
}
export function backup(destination, paths = storagePaths()) {
  destination = resolve(destination);
  if (existsSync(destination))
    throw new Error(
      "Backup destination already exists. Choose a new directory.",
    );
  if (
    inside(paths.research, destination) ||
    inside(destination, paths.research) ||
    inside(destination, paths.dashboard)
  )
    throw new Error("Choose a backup location separate from live storage.");
  const entries = collect(paths.research)
    .filter((file) => resolve(file.path) !== paths.dashboard)
    .map((file) => ({
      name: "research/" + file.relative,
      bytes: readJson(file.path),
    }));
  if (existsSync(paths.dashboard)) {
    if (lstatSync(paths.dashboard).isSymbolicLink())
      throw new Error("Dashboard storage must not be a symbolic link.");
    entries.push({ name: "dashboard.json", bytes: readJson(paths.dashboard) });
  }
  if (!entries.length)
    throw new Error(
      "No saved JSON data found at the configured storage paths.",
    );
  // Read and validate everything before creating the snapshot. Only storage JSON
  // is included, never .env or provider credentials. The operator must stop writes.
  mkdirSync(destination, { recursive: true, mode: 0o700 });
  for (const entry of entries) {
    const target = join(destination, entry.name);
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    writeFileSync(target, entry.bytes, { flag: "wx", mode: 0o600 });
  }
  const manifest = {
    format: 1,
    created_at: new Date().toISOString(),
    files: entries.map((e) => ({ path: e.name, sha256: hash(e.bytes) })),
  };
  writeFileSync(
    join(destination, "manifest.json"),
    JSON.stringify(manifest, null, 2),
    { flag: "wx", mode: 0o600 },
  );
  return manifest;
}
export function restore(snapshot, paths = storagePaths()) {
  snapshot = resolve(snapshot);
  if (
    inside(snapshot, paths.research) ||
    inside(paths.research, snapshot) ||
    inside(snapshot, paths.dashboard)
  )
    throw new Error("Snapshot and destination must be separate.");
  const manifest = JSON.parse(
    readFileSync(join(snapshot, "manifest.json"), "utf8"),
  );
  if (
    manifest.format !== 1 ||
    !Array.isArray(manifest.files) ||
    !manifest.files.length
  )
    throw new Error("Unsupported or empty backup manifest.");
  const seen = new Set();
  const entries = manifest.files.map((entry) => {
    if (
      typeof entry.path !== "string" ||
      !/^(dashboard\.json|research\/[A-Za-z0-9_./-]+\.json)$/.test(
        entry.path,
      ) ||
      entry.path.split("/").some((p) => p === ".." || p === "." || !p) ||
      seen.has(entry.path)
    )
      throw new Error("Unsafe or duplicate backup path.");
    seen.add(entry.path);
    const parts = entry.path.split("/");
    let current = snapshot;
    for (const part of parts) {
      current = join(current, part);
      if (lstatSync(current).isSymbolicLink())
        throw new Error("Backup must not contain symbolic links.");
    }
    const bytes = readJson(current);
    if (hash(bytes) !== entry.sha256)
      throw new Error("Backup checksum mismatch. Nothing was restored.");
    return {
      bytes,
      target:
        entry.path === "dashboard.json"
          ? paths.dashboard
          : join(paths.research, entry.path.slice(9)),
    };
  });
  if (
    existsSync(paths.dashboard) ||
    (existsSync(paths.research) &&
      (lstatSync(paths.research).isSymbolicLink() ||
        readdirSync(paths.research).length))
  )
    throw new Error(
      "Restore requires an absent dashboard file and an empty research directory. Existing records will not be overwritten.",
    );
  for (const entry of entries) {
    mkdirSync(dirname(entry.target), { recursive: true, mode: 0o700 });
    writeFileSync(entry.target, entry.bytes, { flag: "wx", mode: 0o600 });
  }
  return manifest;
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const [action, directory, ...flags] = process.argv.slice(2);
    if (
      !["backup", "restore"].includes(action) ||
      !directory ||
      !flags.includes("--offline")
    )
      throw new Error(
        "Usage: npm run storage -- backup|restore DIRECTORY --offline. Stop the application first.",
      );
    const result = action === "backup" ? backup(directory) : restore(directory);
    console.log(
      `${action}: ${result.files.length} JSON files processed. Protect this directory; it contains company and contact data.`,
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
