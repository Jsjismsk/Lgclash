// Publish all three clients together by default. A Windows-first release
// can be completed later without replacing its tag, notes URL or ZIP.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { prepareRelease } from "./release-assets.mjs";

const [notesFile, option, ...rest] = process.argv.slice(2);
const mode = !option ? "all" : option === "--windows-only" ? "windows" : option === "--complete" ? "complete" : "";
if (!notesFile || !mode || rest.length)
  throw Error("Usage: pnpm release:publish <release-notes.md> [--windows-only | --complete]");
const notes = resolve(notesFile);
if (!readFileSync(notes, "utf8").trim()) throw Error("Release notes are empty");
process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const run = (bin, ...args) => execFileSync(bin, args, {
  encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 16 * 1024 * 1024,
}).trim();
const gh = (...args) => run("gh", ...args);
run("node", "scripts/version.mjs", "--check");
const version = JSON.parse(readFileSync("package.json", "utf8")).version;
const tag = "v" + version;
const directory = "artifacts/" + tag;
const windowsDir = mode === "windows" ? "windows/artifacts" : directory;
const repo = gh("repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner");
const commit = run("git", "rev-parse", "HEAD");
const releases = "repos/" + repo + "/releases";
function checkTag() {
  if (gh("api", "repos/" + repo + "/commits/" + tag, "--jq", ".sha") !== commit)
    throw Error("Rebuild from the commit pointed to by " + tag);
}
checkTag();
const lookup = gh("api", releases + "?per_page=100", "--paginate", "--jq",
  '.[] | select(.tag_name == "' + tag + '") | .id');
const read = id => JSON.parse(gh("api", releases + "/" + id));
const existing = lookup ? read(lookup) : undefined;
const plan = prepareRelease({ version, commit, mode, directory, windowsDir, existing });
const title = "Lgclash " + tag + (plan.latest ? " · Windows, Android & macOS" : " · Windows x64");
const metadata = ["--title", title, "--notes-file", notes];
if (!existing) gh("release", "create", tag, "--verify-tag", "--draft", "--latest=false", ...metadata);
const id = existing?.id ?? gh("api", releases + "?per_page=100", "--jq",
  '.[] | select(.tag_name == "' + tag + '" and .draft) | .id');
if (!id) throw Error("Cannot locate the release draft");
for (const file of plan.files) gh("release", "upload", tag, file);
const result = read(id);
if (result.draft !== (mode !== "complete") || plan.pending(result).length)
  throw Error("Check the release state and asset digests before continuing");
checkTag();
console.log(gh("release", "edit", tag, ...metadata, "--draft=false", "--latest=" + plan.latest));
