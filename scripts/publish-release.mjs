// Publish one GitHub release only after both platform assets have been verified.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { releaseNotes } from "./release-notes.mjs";

if (process.argv.length !== 3) throw Error("Usage: pnpm release:publish <release-notes.md>");
const notes = resolve(process.argv[2]);
if (!readFileSync(notes, "utf8").trim()) throw Error("Release notes are empty");
process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const run = (bin, ...args) => execFileSync(bin, args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const gh = (...args) => run("gh", ...args);
run("node", "scripts/version.mjs", "--check");
const version = JSON.parse(readFileSync("package.json", "utf8")).version;
const tag = "v" + version;
const dir = "artifacts/" + tag;
const apk = "Lgclash-" + tag + "-android-arm64-v8a.apk";
const dmg = "Lgclash-" + version + "-macOS-universal.dmg";
const names = [apk, dmg, apk + ".sha256", dmg + ".sha256", "THIRD_PARTY_NOTICES.txt", "THIRD_PARTY_NOTICES.md"];
const digest = new Map();
for (const name of names) {
  const hash = createHash("sha256").update(readFileSync(dir + "/" + name)).digest("hex");
  digest.set(name, "sha256:" + hash);
  if ((name === apk || name === dmg) && readFileSync(dir + "/" + name + ".sha256", "utf8").trim() !== hash + "  " + name) {
    throw Error("Checksum mismatch: " + name);
  }
}
const repo = gh("repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner");
const commit = run("git", "rev-parse", "HEAD");
const remoteTag = gh("api", "repos/" + repo + "/commits/" + tag, "--jq", ".sha");
if (remoteTag !== commit || readFileSync(dir + "/.commit", "utf8").trim() !== commit) {
  throw Error("Rebuild from the commit pointed to by the remote tag " + tag);
}
const highlights = readFileSync(notes, "utf8").trim();
if ((highlights.match(/^\d+[.]\s+\S.+/gm) ?? []).length < 5) throw Error("Include at least five release highlights");
const body = releaseNotes(highlights, names, readFileSync(dir + "/.mac-signing", "utf8").trim(), {repo, tag});
gh("release", "create", tag, "--verify-tag", "--draft", "--latest=false", "--title",
  "Lgclash " + tag + " · " + (highlights.match(/^## (.+)$/m)?.[1] ?? "Android & macOS") + (version.startsWith("0.") ? " · 测试版" : ""),
  "--notes", body, ...names.map(name => dir + "/" + name));
const draft = JSON.parse(gh("release", "view", tag, "--json", "isDraft,assets,body"));
if (!draft.isDraft || draft.body.trim() !== body.trim() || draft.assets.length !== names.length ||
    !names.every(name => draft.assets.some(a => a.name === name && a.state === "uploaded" && a.digest === digest.get(name)))) {
  throw Error("Release left in draft: GitHub asset verification failed");
}
console.log(gh("release", "edit", tag, "--draft=false", "--latest=true"));
