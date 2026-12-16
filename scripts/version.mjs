// Root package.json is the release version. Keep tool-specific files in sync
// without requiring Xcode, Gradle or Cargo for a version bump.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const args = process.argv.slice(2);
const current = JSON.parse(readFileSync("package.json", "utf8")).version;
const check = args[0] === "--check" || args[0] === "--build-number";
const version = check ? current : args[0] ?? current;
if (args.length > 1 || !/^(0|[1-9]\d*)\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.test(version)) {
  throw Error("Usage: node scripts/version.mjs [X.Y.Z | --check]");
}

// Match Tauri's Android versionCode, including during the transition from macos-v0.9.x.
const [major, minor, patch] = version.split(".").map(Number);
const code = major * 1_000_000 + minor * 1_000 + patch;
if (!Number.isSafeInteger(code) || code < 1 || code > 2_100_000_000) throw Error("Invalid Android versionCode");

const fields = [
  ["package.json", /^  "version": "([^"]+)",/m],
  ["src-tauri/tauri.conf.json", /^  "version": "([^"]+)",/m],
  ["src-tauri/Cargo.toml", /^version = "([^"]+)"/m],
  ["src-tauri/Cargo.lock", /^name = "lgclash"\r?\nversion = "([^"]+)"/m],
  ["apple/web/package.json", /^  "version": "([^"]+)",/m],
  ["windows/web/package.json", /^  "version": "([^"]+)",/m],
  ["windows/CMakeLists.txt", /^project\(Lgclash VERSION (\S+) LANGUAGES CXX\)/m],
  ["windows/app.rc", /^FILEVERSION ([\d,]+)/m, [major, minor, patch, 0].join(",")],
  ["windows/app.rc", /^PRODUCTVERSION ([\d,]+)/m, [major, minor, patch, 0].join(",")],
  ["windows/app.rc", /VALUE "FileVersion", "([^"]+)"/, version + ".0"],
  ["windows/app.rc", /VALUE "ProductVersion", "([^"]+)"/],
  ["apple/ios/project.yml", /^    CURRENT_PROJECT_VERSION: (\d+)/m, String(code)],
  ["apple/ios/project.yml", /^    MARKETING_VERSION: '([^']+)'/m],
];
const pending = new Map();
for (const [file, pattern, target = version] of fields) {
  const src = pending.get(file) ?? readFileSync(file, "utf8");
  const found = src.match(pattern);
  if (!found) throw Error("Missing version in " + file);
  if (found[1] !== target) pending.set(file, src.replace(pattern, () => found[0].replace(found[1], target)));
}
if (check && pending.size) throw Error("Version mismatch in " + [...pending.keys()].join(", "));
for (const [file, content] of pending) writeFileSync(file, content);
console.log(args[0] === "--build-number" ? code : "Lgclash v" + version);
